import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Sparkles,
  Tag,
  Zap,
} from 'lucide-react';
import { KobanIcon } from '@/components/koban/KobanIcon';
import { ButtonLineLoader } from '@/components/ui/LineLoader';
import { useAuth } from '@/contexts/AuthContext';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { usePlansConfig } from '@/hooks/usePlansConfig';
import { GuestProBlockedView } from '@/components/plans/GuestProBlockedView';
import { ProLockedStateCard } from '@/components/plans/ProLockedStateCard';
import { SettingsSheet } from '@/components/settings/SettingsSheet';
import {
  buildPlansCatalog,
  calculatePlanExpiryPkt,
  getProPlanById,
  evaluatePlanPurchaseEligibility,
  type ProPlanId,
} from '@/config/plans';
import { getPlanTierFromPlanId, type PaidPlanTier } from '@/lib/planTier';
import {
  PAYMENT_METHODS_LIST,
  PAYMENT_METHODS_PAIR_LABEL,
  type PaymentMethodId,
} from '@/constants/branding';
import {
  purchaseProWithKobans,
  submitProPaymentRequest,
  validateProCoupon,
  redeemProCoupon,
  mapPlanActivationError,
  type ValidatedProCoupon,
} from '@/services/proSubscriptionService';
import { useLanguage } from '@/contexts/LanguageContext';

export interface ProCheckoutSheetProps {
  open: boolean;
  onClose: () => void;
  initialPlanId?: ProPlanId;
  uid?: string | null;
  userEmail?: string | null;
  userName?: string | null;
  kobanBalance: number | null;
  balanceLoaded?: boolean;
  currentProExpiresAt?: unknown;
  hasPendingProRequest?: boolean;
  onOpenGetKobans: (neededAmount?: number) => void;
  onSuccess?: (result: {
    mode: 'kobans' | 'pkr';
    planId: ProPlanId;
    newExpiryLabel?: string;
    newBalance?: number;
  }) => void;
  onStartPracticing?: () => void;
}

/**
 * Boardly Pro & Boardly Plus Checkout Sheet built on SettingsSheet.
 * Supports Monthly/Annual switching, Kobans instant activation, JazzCash/Opay manual TID payment,
 * Pro-to-Plus unused Pro day credit preview, Plus renewal, coupon redemption, and Plus->Pro purchase guard.
 */
export function ProCheckoutSheet({
  open,
  onClose,
  initialPlanId = 'pro_monthly',
  uid,
  userEmail,
  userName,
  kobanBalance,
  balanceLoaded = true,
  currentProExpiresAt,
  hasPendingProRequest = false,
  onOpenGetKobans,
  onSuccess,
  onStartPracticing,
}: ProCheckoutSheetProps) {
  const { isGuest } = useAuth();
  const { t, formatPKR, formatNumber } = useLanguage();
  const { planStatus, refreshPlanStatus } = useEffectivePlan();
  const { config: plansConfig } = usePlansConfig();
  const catalog = useMemo(() => buildPlansCatalog(plansConfig), [plansConfig]);
  const discountPercent = plansConfig.annualDiscountPercent;

  const [selectedPlanId, setSelectedPlanId] = useState<ProPlanId>(initialPlanId);
  const [paymentOption, setPaymentOption] = useState<'kobans' | 'pkr' | null>(null);
  const [selectedPkrMethod, setSelectedPkrMethod] = useState<PaymentMethodId>('jazzcash');
  const [tidInput, setTidInput] = useState('');
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => `plan_chk_${Date.now()}`);

  // Coupon state
  const [couponInput, setCouponInput] = useState('');
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [appliedCoupon, setAppliedCoupon] = useState<ValidatedProCoupon | null>(null);

  const [completedState, setCompletedState] = useState<{
    mode: 'kobans' | 'pkr' | 'coupon';
    planTier: PaidPlanTier;
    planName: string;
    durationDays: number;
    extraCreditDays?: number;
    newExpiryLabel: string;
    wasExtension: boolean;
    previousExpiryLabel: string | null;
    kobansSpent?: number;
    balanceAfter?: number;
    pkrAmount?: number;
    tid?: string;
    couponCode?: string | null;
  } | null>(null);

  const kobanBalanceRef = useRef(kobanBalance);
  kobanBalanceRef.current = kobanBalance;
  const balanceLoadedRef = useRef(balanceLoaded);
  balanceLoadedRef.current = balanceLoaded;
  const plansConfigRef = useRef(plansConfig);
  plansConfigRef.current = plansConfig;
  const refreshPlanStatusRef = useRef(refreshPlanStatus);
  refreshPlanStatusRef.current = refreshPlanStatus;
  const submittingRef = useRef(submitting);
  submittingRef.current = submitting;
  const submitLockRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const handleSheetClose = useCallback(() => {
    if (!submittingRef.current) onCloseRef.current();
  }, []);

  useEffect(() => {
    if (open) {
      refreshPlanStatusRef.current().catch(() => {});
      const resolvedPlan = getProPlanById(initialPlanId, plansConfigRef.current);
      setSelectedPlanId(resolvedPlan.id);
      const currentBal = kobanBalanceRef.current;
      if (
        balanceLoadedRef.current &&
        currentBal !== null &&
        currentBal >= resolvedPlan.price_kobans
      ) {
        setPaymentOption('kobans');
      } else {
        setPaymentOption('pkr');
      }
      setTidInput('');
      setErrorMsg(null);
      setCouponInput('');
      setCouponError(null);
      setAppliedCoupon(null);
      setCompletedState(null);
      setIdempotencyKey(
        `plan_chk_${resolvedPlan.id}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      );
    }
  }, [open, initialPlanId]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (open) {
      document.body.setAttribute('data-pro-checkout-open', 'true');
      return () => {
        document.body.removeAttribute('data-pro-checkout-open');
      };
    }
    document.body.removeAttribute('data-pro-checkout-open');
  }, [open]);

  const handleSelectPlan = async (nextPlanId: ProPlanId) => {
    if (submitting) return;
    setSelectedPlanId(nextPlanId);
    setErrorMsg(null);
    setIdempotencyKey(
      `plan_chk_${nextPlanId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    );
    if (appliedCoupon?.code) {
      setCouponLoading(true);
      try {
        const nextPlan = catalog[nextPlanId] || getProPlanById(nextPlanId, plansConfigRef.current);
        const revalidated = await validateProCoupon({
          code: appliedCoupon.code,
          planId: nextPlanId,
          amount: nextPlan.price_pkr,
          uid,
          plansConfig: plansConfigRef.current,
        });
        setAppliedCoupon(revalidated);
        setCouponError(null);
      } catch (err: any) {
        console.error('[ProCheckoutSheet] Coupon revalidation on plan switch failed:', {
          nextPlanId,
          couponCode: appliedCoupon?.code,
          code: err?.code,
          message: err?.message,
          rawError: err,
        });
        setAppliedCoupon(null);
        setCouponError(mapPlanActivationError(err, t('plans.couponNotValidForItem')));
      } finally {
        setCouponLoading(false);
      }
    }
  };

  const handleApplyCoupon = async () => {
    const clean = couponInput.trim().toUpperCase();
    if (!clean) {
      setCouponError(t('plans.invalidCoupon'));
      return;
    }
    setCouponLoading(true);
    setCouponError(null);
    setErrorMsg(null);
    try {
      const currentPlan = catalog[selectedPlanId] || getProPlanById(selectedPlanId, plansConfigRef.current);
      const validated = await validateProCoupon({
        code: clean,
        planId: selectedPlanId,
        amount: currentPlan.price_pkr,
        uid,
        plansConfig: plansConfigRef.current,
      });
      setAppliedCoupon(validated);
      setCouponInput(validated.code);
      setIdempotencyKey(
        `plan_chk_${selectedPlanId}_${validated.code}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      );
      if (
        !validated.isFreeActivation &&
        balanceLoadedRef.current &&
        kobanBalanceRef.current !== null &&
        kobanBalanceRef.current >= validated.finalKobans &&
        paymentOption === 'pkr' &&
        !tidInput.trim()
      ) {
        setPaymentOption('kobans');
      }
    } catch (err: any) {
      console.error('[ProCheckoutSheet] Apply coupon failed:', {
        selectedPlanId,
        couponCode: clean,
        code: err?.code,
        message: err?.message,
        rawError: err,
      });
      setAppliedCoupon(null);
      setCouponError(mapPlanActivationError(err, t('plans.invalidCoupon')));
    } finally {
      setCouponLoading(false);
    }
  };

  const handleClearCoupon = () => {
    setAppliedCoupon(null);
    setCouponInput('');
    setCouponError(null);
  };

  // Single source of truth: reuse the exact catalog entry rendered on the Monthly / Annual tabs
  const plan = useMemo(
    () => catalog[selectedPlanId] || getProPlanById(selectedPlanId, plansConfig),
    [catalog, selectedPlanId, plansConfig]
  );
  const selectedTier = getPlanTierFromPlanId(plan.id);
  const isPlusCheckout = selectedTier === 'plus';
  const isMaxCheckout = selectedTier === 'max';
  const selectedTierLabel = isMaxCheckout
    ? 'Boardly Max'
    : isPlusCheckout
      ? 'Boardly Plus'
      : 'Boardly Pro';
  const selectedTierShortLabel = isMaxCheckout ? 'Max' : isPlusCheckout ? 'Plus' : 'Pro';
  const tierPlanPair: [ProPlanId, ProPlanId] = isMaxCheckout
    ? ['max_monthly', 'max_annual']
    : isPlusCheckout
      ? ['plus_monthly', 'plus_annual']
      : ['pro_monthly', 'pro_annual'];

  const eligibility = useMemo(
    () => evaluatePlanPurchaseEligibility(planStatus, plan.id, plansConfig),
    [planStatus, plan.id, plansConfig]
  );

  const effectiveDurationDays = appliedCoupon?.durationDays || plan.duration_days;
  const displayOriginalPkr = plan.price_pkr;
  const displayOriginalKobans = plan.price_kobans;
  const effectivePkr = appliedCoupon
    ? Math.max(0, Math.min(displayOriginalPkr, appliedCoupon.finalPkr))
    : displayOriginalPkr;
  const effectiveKobans = appliedCoupon
    ? Math.max(0, Math.min(displayOriginalKobans, appliedCoupon.finalKobans))
    : displayOriginalKobans;
  const displayDiscountPkr = appliedCoupon
    ? Math.max(0, displayOriginalPkr - effectivePkr)
    : 0;
  const isFreeCouponActivation = Boolean(
    appliedCoupon &&
      (appliedCoupon.isFreeActivation || (effectivePkr === 0 && effectiveKobans === 0))
  );

  const currentPersonalTier = planStatus.isPersonalMax
    ? 'max'
    : planStatus.isPersonalPlus
      ? 'plus'
      : planStatus.isPersonalPro
        ? 'pro'
        : 'free';

  const expiryPreview = useMemo(
    () =>
      calculatePlanExpiryPkt({
        currentTier: currentPersonalTier,
        targetTier: selectedTier,
        currentExpiryRaw: planStatus.expiryMs ?? currentProExpiresAt,
        purchasedDays: effectiveDurationDays,
        nowMs: Date.now(),
      }),
    [
      currentPersonalTier,
      selectedTier,
      planStatus.expiryMs,
      currentProExpiresAt,
      effectiveDurationDays,
    ]
  );

  const isBalanceReady = balanceLoaded && kobanBalance !== null;
  const safeBalance = isBalanceReady ? Math.max(0, Math.floor(kobanBalance)) : 0;
  const hasEnoughKobans = isBalanceReady && safeBalance >= effectiveKobans;
  const neededKobans = isBalanceReady ? Math.max(0, effectiveKobans - safeBalance) : 0;
  const balanceAfterKobans = isBalanceReady ? Math.max(0, safeBalance - effectiveKobans) : 0;

  const activePkrConfig = useMemo(
    () =>
      PAYMENT_METHODS_LIST.find((m) => m.id === selectedPkrMethod) ||
      PAYMENT_METHODS_LIST[0],
    [selectedPkrMethod]
  );

  if (open && isGuest) {
    return <GuestProBlockedView variant="sheet" onClose={onClose} />;
  }

  const handleCopy = (value: string, label: string) => {
    void navigator.clipboard?.writeText(value);
    setCopiedField(label);
    window.setTimeout(() => setCopiedField(null), 1800);
  };

  const isLocked =
    !completedState && (hasPendingProRequest || planStatus.state === 'pending' || !eligibility.allowed);

  const cleanTid = tidInput.trim();
  const isSubmitDisabled =
    submitting ||
    (!isFreeCouponActivation &&
      (!paymentOption ||
        (paymentOption === 'kobans' && !hasEnoughKobans) ||
        (paymentOption === 'pkr' && (hasPendingProRequest || cleanTid.length < 5))));

  const handlePrimarySubmit = async () => {
    // Synchronous guard prevents double taps before React commits submitting=true
    if (submitLockRef.current || submitting) {
      return;
    }

    if (!uid) {
      setErrorMsg(t('auth.signInAgain'));
      return;
    }

    if (hasPendingProRequest || planStatus.state === 'pending') {
      setErrorMsg(planStatus.blockReason || t('plans.pendingPaymentBlock'));
      return;
    }

    if (!eligibility.allowed) {
      setErrorMsg(eligibility.reason || t('plans.cannotPurchaseNow'));
      return;
    }

    setErrorMsg(null);

    // Case 1: 100%-Off / Free Coupon Activation (server-side atomic endpoint ONLY)
    if (isFreeCouponActivation && appliedCoupon) {
      submitLockRef.current = true;
      setSubmitting(true);
      try {
        const res = await redeemProCoupon({
          uid,
          userEmail: userEmail || undefined,
          userName: userName || undefined,
          code: appliedCoupon.code,
          planId: plan.id,
          billing: plan.slug,
          idempotencyKey,
        });

        await refreshPlanStatusRef.current().catch(() => {});

        const activatedTier = res.planTier || getPlanTierFromPlanId(res.planId || plan.id);
        const finalExpiryLabel = res.newExpiryLabel || expiryPreview.newExpiryLabel;

        setCompletedState({
          mode: 'coupon',
          planTier: activatedTier,
          planName: res.planName || plan.name,
          durationDays: res.durationDays || effectiveDurationDays,
          extraCreditDays: 0,
          newExpiryLabel: finalExpiryLabel,
          wasExtension: Boolean(res.wasExtension),
          previousExpiryLabel: res.previousExpiryLabel ?? expiryPreview.previousExpiryLabel,
          pkrAmount: 0,
          couponCode: res.coupon?.code || appliedCoupon.code,
        });

        onSuccess?.({
          mode: 'kobans',
          planId: res.planId || plan.id,
          newExpiryLabel: finalExpiryLabel,
          newBalance: safeBalance,
        });
      } catch (err: any) {
        console.error('[ProCheckoutSheet] Free coupon plan activation failed:', {
          planId: plan.id,
          planTier: plan.tier,
          billing: plan.slug,
          couponCode: appliedCoupon.code,
          status: err?.status,
          code: err?.code,
          serverError: err?.serverError || err?.message,
          details: err?.details,
          responseBody: err?.responseBody,
          rawError: err,
        });
        setErrorMsg(mapPlanActivationError(err, t('plans.couldNotActivate')));
      } finally {
        submitLockRef.current = false;
        setSubmitting(false);
      }
      return;
    }

    if (!paymentOption) {
      setErrorMsg(t('plans.choosePaymentMethod'));
      return;
    }

    if (paymentOption === 'kobans') {
      if (!hasEnoughKobans) {
        setErrorMsg(
          t('plans.needMoreKobansForPlan', {
            amount: formatNumber(neededKobans),
            planName: plan.name,
          })
        );
        return;
      }

      submitLockRef.current = true;
      setSubmitting(true);
      try {
        const res = await purchaseProWithKobans({
          uid,
          userEmail: userEmail || undefined,
          userName: userName || undefined,
          planId: plan.id,
          idempotencyKey,
          couponCode: appliedCoupon?.code || null,
        });

        setCompletedState({
          mode: 'kobans',
          planTier: res.planTier,
          planName: res.planName,
          durationDays: res.durationDays,
          extraCreditDays: res.extraCreditDays,
          newExpiryLabel: res.newExpiryLabel,
          wasExtension: res.wasExtension,
          previousExpiryLabel: res.previousExpiryLabel,
          kobansSpent: res.kobansCharged,
          balanceAfter: res.balanceAfter,
          couponCode: appliedCoupon?.code || null,
        });

        onSuccess?.({
          mode: 'kobans',
          planId: res.planId,
          newExpiryLabel: res.newExpiryLabel,
          newBalance: res.balanceAfter,
        });
      } catch (err: any) {
        console.error('[ProCheckoutSheet] Kobans plan purchase failed:', {
          planId: plan.id,
          planTier: plan.tier,
          billing: plan.slug,
          couponCode: appliedCoupon?.code || null,
          status: err?.status,
          code: err?.code,
          message: err?.message,
          rawError: err,
        });
        setErrorMsg(
          mapPlanActivationError(
            err,
            t('plans.activationFailed', {
              tier: selectedTierLabel,
            })
          )
        );
      } finally {
        submitLockRef.current = false;
        setSubmitting(false);
      }
    } else {
      if (cleanTid.length < 5) {
        setErrorMsg(t('plans.enterValidTid'));
        return;
      }

      submitLockRef.current = true;
      setSubmitting(true);
      try {
        const res = await submitProPaymentRequest({
          uid,
          userEmail: userEmail || undefined,
          userName: userName || undefined,
          planId: plan.id,
          method: selectedPkrMethod,
          transactionId: cleanTid,
          couponCode: appliedCoupon?.code || null,
        });

        setCompletedState({
          mode: 'pkr',
          planTier: selectedTier,
          planName: res.planName,
          durationDays: effectiveDurationDays,
          extraCreditDays: eligibility.extraPlusDays,
          newExpiryLabel: expiryPreview.newExpiryLabel,
          wasExtension: eligibility.isPlusRenewal,
          previousExpiryLabel: expiryPreview.previousExpiryLabel,
          pkrAmount: res.amountPkr,
          tid: res.tid,
          couponCode: appliedCoupon?.code || null,
        });

        onSuccess?.({
          mode: 'pkr',
          planId: plan.id,
        });
      } catch (err: any) {
        console.error('[ProCheckoutSheet] Manual payment request submission failed:', {
          planId: plan.id,
          planTier: plan.tier,
          billing: plan.slug,
          couponCode: appliedCoupon?.code || null,
          status: err?.status,
          code: err?.code,
          message: err?.message,
          rawError: err,
        });
        setErrorMsg(mapPlanActivationError(err, t('plans.submitPaymentError')));
      } finally {
        submitLockRef.current = false;
        setSubmitting(false);
      }
    }
  };

  const footerNode =
    !completedState && !isLocked ? (
      <button
        type="button"
        disabled={isSubmitDisabled}
        onClick={() => void handlePrimarySubmit()}
        className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full px-5 text-[15px] font-semibold text-white transition-[transform,opacity] duration-150 active:scale-[0.985] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
        style={{ backgroundColor: 'var(--accent)' }}
      >
        {submitting ? (
          <ButtonLineLoader label={t('common.processing')} />
        ) : isFreeCouponActivation ? (
          <>
            <Sparkles className="h-4 w-4 shrink-0" />
            <span>
              {t('plans.activateFreePass', {
                tier: selectedTierShortLabel,
                code: appliedCoupon?.code || '',
              })}
            </span>
          </>
        ) : paymentOption === 'kobans' ? (
          <>
            {isPlusCheckout || isMaxCheckout ? (
              <Sparkles className="h-4 w-4 shrink-0" />
            ) : (
              <Zap className="h-4 w-4 shrink-0" />
            )}
            <span className="ltr-nums">
              {t('plans.payWithKobansCount', { amount: formatNumber(effectiveKobans) })}
            </span>
          </>
        ) : (
          <>
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span className="tabular-nums ltr-nums">
              {t('plans.submitPaymentPrice', { price: formatPKR(effectivePkr) })}
            </span>
          </>
        )}
      </button>
    ) : undefined;

  return (
    <SettingsSheet
      open={open}
      onClose={handleSheetClose}
      title={plan.name}
      showCloseButton
      footer={footerNode}
    >
      {completedState ? (
        <div className="space-y-4 py-2 text-center">
          <div
            className="mx-auto flex h-14 w-14 items-center justify-center rounded-full"
            style={{
              backgroundColor: 'var(--success-bg)',
              color: 'var(--success)',
            }}
          >
            <CheckCircle2 className="h-7 w-7" />
          </div>

          {completedState.mode === 'kobans' || completedState.mode === 'coupon' ? (
            <div className="space-y-2">
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold"
                style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
              >
                <Sparkles className="h-3.5 w-3.5" />
                {t('plans.instantActivation')}
              </span>
              <h3 className="text-[20px] font-semibold" style={{ color: 'var(--text)' }}>
                {t('plans.activatedUntil', {
                  tier:
                    completedState.planTier === 'max'
                      ? 'Boardly Max'
                      : completedState.planTier === 'plus'
                        ? 'Boardly Plus'
                        : 'Boardly Pro',
                  date: completedState.newExpiryLabel || t('plans.activeMembership'),
                })}
              </h3>
              <p className="text-[14px]" style={{ color: 'var(--text-muted)' }}>
                {completedState.extraCreditDays && completedState.extraCreditDays > 0
                  ? t('plans.includesBonusDays', {
                      days: formatNumber(completedState.extraCreditDays),
                    })
                  : completedState.wasExtension && completedState.previousExpiryLabel
                  ? t('plans.extendedFromTo', {
                      from: completedState.previousExpiryLabel,
                      to: completedState.newExpiryLabel || completedState.previousExpiryLabel,
                    })
                  : t('plans.planNowActive', {
                      planName:
                        completedState.planName ||
                        (completedState.planTier === 'max'
                          ? 'Boardly Max'
                          : completedState.planTier === 'plus'
                            ? 'Boardly Plus'
                            : 'Boardly Pro'),
                      days: formatNumber(completedState.durationDays ?? 0),
                    })}
              </p>

              <div
                className="mt-3 space-y-2 rounded-[24px] p-4 text-start text-[14px]"
                style={{
                  backgroundColor: 'var(--bg)',
                  border: '1px solid var(--border)',
                }}
              >
                {completedState.mode === 'coupon' ? (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span style={{ color: 'var(--text-muted)' }}>{t('plans.couponCode')}</span>
                      <span
                        className="inline-flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400"
                      >
                        <Tag className="h-3.5 w-3.5" />
                        <span>{completedState.couponCode || '—'}</span>
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span style={{ color: 'var(--text-muted)' }}>{t('plans.exactAmount')}</span>
                      <span className="font-semibold tabular-nums ltr-nums" style={{ color: 'var(--success)' }}>
                        {formatPKR(0)} (100% off)
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span style={{ color: 'var(--text-muted)' }}>{t('plans.kobansSpent')}</span>
                      <span className="font-semibold tabular-nums ltr-nums" style={{ color: 'var(--accent)' }}>
                        -{formatNumber(completedState.kobansSpent ?? 0)} Kobans
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span style={{ color: 'var(--text-muted)' }}>{t('plans.remainingBalance')}</span>
                      <span
                        className="inline-flex items-center gap-1 font-semibold tabular-nums ltr-nums"
                        style={{ color: 'var(--text)' }}
                      >
                        <KobanIcon size={14} decorative />
                        <span>{formatNumber(completedState.balanceAfter ?? 0)} Kobans</span>
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold"
                style={{ backgroundColor: 'var(--koban-bg)', color: 'var(--koban)' }}
              >
                <Clock className="h-3.5 w-3.5" />
                {t('plans.verificationQueued')}
              </span>
              <h3 className="text-[20px] font-semibold" style={{ color: 'var(--text)' }}>
                {t('plans.requestReceived')}
              </h3>
              <p className="text-[14px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                {t('plans.requestReceivedBody', {
                  amount: formatPKR(completedState.pkrAmount ?? 0),
                  tid: completedState.tid || '—',
                  planName: completedState.planName || 'Boardly Pro',
                })}
              </p>
            </div>
          )}

          <div className="pt-2">
            {completedState.mode === 'kobans' || completedState.mode === 'coupon' ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onStartPracticing?.();
                }}
                className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-full text-[15px] font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                <span>{t('plans.startPracticing')}</span>
                <ArrowRight className="h-4 w-4 rtl-mirror" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="flex min-h-[50px] w-full items-center justify-center rounded-full text-[15px] font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                {t('common.done')}
              </button>
            )}
          </div>
        </div>
      ) : isLocked ? (
        <div className="py-1 space-y-3">
          <ProLockedStateCard planStatus={planStatus} compact />
          {eligibility.reason && (
            <p className="px-2 text-center text-[13px] font-medium" style={{ color: 'var(--text-muted)' }}>
              {eligibility.reason}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* 1. Pass Switch (Monthly | Annual for selected tier) */}
          <div
            role="tablist"
            aria-label={t('plans.choosePassDuration')}
            className="grid grid-cols-2 gap-1.5 rounded-full p-1.5"
            style={{
              backgroundColor: 'var(--bg)',
              border: '1px solid var(--border)',
            }}
          >
            {tierPlanPair.map((pid) => {
              const p = catalog[pid];
              const active = selectedPlanId === pid;
              const isAnn = p.slug === 'annual';
              return (
                <button
                  key={pid}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => void handleSelectPlan(pid)}
                  className="min-h-[44px] rounded-full px-3 text-[13px] font-semibold transition-colors cursor-pointer ltr-nums"
                  style={
                    active
                      ? { backgroundColor: 'var(--accent)', color: '#ffffff' }
                      : { backgroundColor: 'transparent', color: 'var(--text-muted)' }
                  }
                >
                  {isAnn
                    ? t('plans.annualTabPrice', {
                        percent: formatNumber(discountPercent),
                        price: formatPKR(p.price_pkr),
                      })
                    : t('plans.monthlyTabPrice', {
                        price: formatPKR(p.price_pkr),
                      })}
                </button>
              );
            })}
          </div>

          {/* 2. Summary Card (including Pro->Plus credit preview) */}
          <div
            className="overflow-hidden rounded-[24px]"
            style={{
              backgroundColor: 'var(--bg)',
              border: isPlusCheckout
                ? '1px solid rgba(245, 158, 11, 0.45)'
                : '1px solid var(--border)',
            }}
          >
            <div
              className="flex items-center justify-between gap-3 px-4 py-3.5"
              style={{ borderBottom: '1px solid var(--border)' }}
            >
              <span className="text-[14px]" style={{ color: 'var(--text-muted)' }}>
                {t('plans.planLabel')}
              </span>
              <span
                className="inline-flex items-center gap-1.5 text-end text-[14px] font-semibold"
                style={{ color: isPlusCheckout ? 'var(--koban)' : 'var(--text)' }}
              >
                {isPlusCheckout && <Sparkles className="h-3.5 w-3.5" />}
                <span>{plan.name}</span>
              </span>
            </div>

            <div
              className="flex items-center justify-between gap-3 px-4 py-3.5"
              style={{ borderBottom: '1px solid var(--border)' }}
            >
              <span className="text-[14px]" style={{ color: 'var(--text-muted)' }}>
                {t('plans.priceAndKobanEquivalent')}
              </span>
              <span
                className="text-end text-[14px] font-semibold tabular-nums ltr-nums"
                style={{ color: 'var(--text)' }}
              >
                {appliedCoupon && effectivePkr < displayOriginalPkr && (
                  <span
                    className="me-1.5 text-[12px] font-normal line-through tabular-nums"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {formatPKR(displayOriginalPkr)}
                  </span>
                )}
                {formatPKR(effectivePkr)} ·{' '}
                {appliedCoupon && effectiveKobans < displayOriginalKobans && (
                  <span
                    className="me-1 text-[12px] font-normal line-through tabular-nums"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {formatNumber(displayOriginalKobans)}
                  </span>
                )}
                <span style={{ color: 'var(--koban)' }}>
                  {formatNumber(effectiveKobans)} Kobans
                </span>
              </span>
            </div>

            {(expiryPreview.replacesActivePro || eligibility.isUpgradeFromProToPlus) && (
              <div
                className="flex items-center justify-between gap-3 px-4 py-3"
                style={{
                  borderBottom: '1px solid var(--border)',
                  background:
                    'linear-gradient(135deg, rgba(217, 119, 6, 0.08), rgba(245, 158, 11, 0.12))',
                }}
              >
                <span
                  className="text-[13px] font-semibold"
                  style={{ color: 'var(--koban)' }}
                >
                  {t('plans.currentProPassDaysLeft', {
                    days: formatNumber(expiryPreview.replacedProDaysRemaining || planStatus.daysLeft),
                  })}
                </span>
                <span
                  className="text-end text-[13px] font-bold"
                  style={{ color: 'var(--koban)' }}
                >
                  {t('plans.replacedByPlusNotStacked')}
                </span>
              </div>
            )}

            {appliedCoupon && (
              <div
                className="flex items-center justify-between gap-3 px-4 py-3"
                style={{ borderBottom: '1px solid var(--border)' }}
              >
                <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-emerald-600 dark:text-emerald-400">
                  <Tag className="h-3.5 w-3.5" />
                  {t('plans.couponCodeBadge', { code: appliedCoupon.code })}
                </span>
                <span className="text-[13px] font-semibold tabular-nums ltr-nums text-emerald-600 dark:text-emerald-400">
                  {appliedCoupon.couponType === 'kob' && appliedCoupon.bonusKobans > 0
                    ? t('plans.bonusKobansDiscount', {
                        amount: formatNumber(appliedCoupon.bonusKobans),
                      })
                    : appliedCoupon.couponType === 'flat' && displayDiscountPkr > 0
                      ? `−${formatPKR(displayDiscountPkr)}`
                      : `−${formatNumber(appliedCoupon.percentOff)}% (−${formatPKR(displayDiscountPkr)})`}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 px-4 py-3.5">
              <span className="text-[14px]" style={{ color: 'var(--text-muted)' }}>
                {t('plans.newExpiryDate')}
              </span>
              <span className="text-end text-[14px] font-semibold ltr-nums" style={{ color: 'var(--text)' }}>
                {expiryPreview.isSameTierExtension
                  ? t('plans.expiryDaysAdded', {
                      date: expiryPreview.newExpiryLabel || '—',
                      days: formatNumber(expiryPreview.daysAdded ?? 0),
                    })
                  : t('plans.expiryDaysTotal', {
                      date: expiryPreview.newExpiryLabel || '—',
                      days: formatNumber(expiryPreview.daysAdded ?? 0),
                    })}
              </span>
            </div>
          </div>

          {/* 3. Coupon Pill Input + Apply */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-1">
              <label
                htmlFor="pro-coupon-input"
                className="text-[13px] font-medium"
                style={{ color: 'var(--text-muted)' }}
              >
                {t('plans.couponCode')}
              </label>
              {appliedCoupon && (
                <button
                  type="button"
                  onClick={handleClearCoupon}
                  disabled={submitting || couponLoading}
                  className="text-[13px] font-medium underline cursor-pointer"
                  style={{ color: 'var(--danger)' }}
                >
                  {t('common.remove')}
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <input
                id="pro-coupon-input"
                type="text"
                dir="ltr"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="done"
                value={couponInput}
                disabled={Boolean(appliedCoupon) || couponLoading || submitting}
                onChange={(e) => {
                  setCouponInput(e.target.value);
                  if (couponError) setCouponError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !appliedCoupon && !couponLoading) {
                    e.preventDefault();
                    void handleApplyCoupon();
                  }
                }}
                placeholder={t('plans.enterPromoCode')}
                className="h-[48px] min-w-0 flex-1 rounded-full px-4 text-[14px] uppercase outline-none placeholder:normal-case placeholder:text-[var(--placeholder)] disabled:opacity-65"
                style={{
                  backgroundColor: 'var(--bg)',
                  border: `1px solid ${couponError ? 'var(--danger-border)' : 'var(--border)'}`,
                  color: 'var(--text)',
                }}
              />
              {!appliedCoupon ? (
                <button
                  type="button"
                  onClick={() => void handleApplyCoupon()}
                  disabled={couponLoading || submitting || !couponInput.trim()}
                  className="h-[48px] shrink-0 rounded-full px-5 text-[14px] font-semibold transition-[transform,opacity] duration-150 active:scale-[0.97] cursor-pointer disabled:opacity-45"
                  style={{
                    backgroundColor: 'var(--bg)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)',
                  }}
                >
                  {couponLoading ? t('plans.checking') : t('common.apply')}
                </button>
              ) : (
                <span
                  className="inline-flex h-[48px] shrink-0 items-center gap-1 rounded-full px-4 text-[13px] font-semibold"
                  style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                >
                  <Check className="h-4 w-4" />
                  {t('plans.applied')}
                </span>
              )}
            </div>
            {appliedCoupon && !couponError && (
              <p
                role="status"
                className="flex items-center gap-1.5 px-2 text-[12px] font-medium text-emerald-600 dark:text-emerald-400"
              >
                <Check className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {appliedCoupon.couponType === 'kob' && appliedCoupon.bonusKobans > 0
                    ? t('plans.couponAppliedBonus', {
                        amount: formatNumber(appliedCoupon.bonusKobans),
                      })
                    : t('plans.couponAppliedLabel', {
                        label: appliedCoupon.label || appliedCoupon.code || t('plans.applied'),
                      })}
                </span>
              </p>
            )}
            {couponError && (
              <p className="px-2 text-[12px]" style={{ color: 'var(--danger)' }}>
                {couponError}
              </p>
            )}
          </div>

          {/* 4. Payment Method Radio Rows */}
          {!isFreeCouponActivation && (
            <div className="space-y-2.5">
              <div className="px-1 text-[13px] font-medium" style={{ color: 'var(--text-muted)' }}>
                {t('plans.paymentMethod')}
              </div>

              {/* Option A: Pay with Kobans (Instant) */}
              <div
                role="radio"
                aria-checked={paymentOption === 'kobans' && hasEnoughKobans}
                aria-disabled={!hasEnoughKobans}
                tabIndex={hasEnoughKobans ? 0 : -1}
                onClick={() => {
                  if (hasEnoughKobans && !submitting) {
                    setPaymentOption('kobans');
                    setErrorMsg(null);
                  }
                }}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && hasEnoughKobans && !submitting) {
                    e.preventDefault();
                    setPaymentOption('kobans');
                    setErrorMsg(null);
                  }
                }}
                className={`rounded-[24px] p-4 transition-colors ${
                  hasEnoughKobans ? 'cursor-pointer' : 'opacity-80'
                }`}
                style={{
                  backgroundColor: 'var(--bg)',
                  border:
                    paymentOption === 'kobans' && hasEnoughKobans
                      ? '1.5px solid var(--accent)'
                      : '1px solid var(--border)',
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border"
                      style={{
                        borderColor:
                          paymentOption === 'kobans' && hasEnoughKobans
                            ? 'var(--accent)'
                            : 'var(--border)',
                        backgroundColor:
                          paymentOption === 'kobans' && hasEnoughKobans
                            ? 'var(--accent)'
                            : 'transparent',
                      }}
                    >
                      {paymentOption === 'kobans' && hasEnoughKobans && (
                        <Check className="h-3 w-3 text-white" strokeWidth={3} />
                      )}
                    </span>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>
                          {t('plans.payWithKobans')}
                        </span>
                        <span
                          className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                          style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                        >
                          {t('plans.instant')}
                        </span>
                      </div>

                      <div className="mt-1 text-[13px]" style={{ color: 'var(--text-muted)' }}>
                        {t('plans.yourBalanceLabel')}{' '}
                        {!isBalanceReady ? (
                          <span
                            className="inline-block h-3.5 w-14 align-middle animate-pulse rounded-full"
                            style={{ backgroundColor: 'var(--skeleton)' }}
                            aria-label={t('plans.loadingKobansBalance')}
                          />
                        ) : (
                          <strong className="ltr-nums" style={{ color: 'var(--text)' }}>
                            {formatNumber(safeBalance)} Kobans
                          </strong>
                        )}
                        {hasEnoughKobans && (
                          <span className="ltr-nums">
                            {' '}· {t('plans.afterBalance', { amount: formatNumber(balanceAfterKobans) })}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <span
                    className="inline-flex shrink-0 items-center gap-1 text-[13px] font-semibold tabular-nums ltr-nums"
                    style={{ color: 'var(--koban)' }}
                  >
                    <KobanIcon size={14} decorative />
                    {formatNumber(effectiveKobans)}
                  </span>
                </div>

                {isBalanceReady && !hasEnoughKobans && (
                  <div
                    className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5"
                    style={{
                      backgroundColor: 'var(--card)',
                      border: '1px solid var(--border)',
                    }}
                  >
                    <span className="text-[13px] font-medium" style={{ color: 'var(--koban)' }}>
                      {t('plans.needMoreKobans', { amount: formatNumber(neededKobans) })}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenGetKobans(Math.max(500, Math.ceil(neededKobans / 100) * 100));
                      }}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold text-white cursor-pointer"
                      style={{ backgroundColor: 'var(--accent)' }}
                    >
                      <KobanIcon size={13} decorative />
                      <span>{t('kobans.getKobans')}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Option B: Pay with JazzCash / Opay */}
              <div
                role="radio"
                aria-checked={paymentOption === 'pkr'}
                tabIndex={0}
                onClick={() => {
                  if (!submitting) {
                    setPaymentOption('pkr');
                    setErrorMsg(null);
                  }
                }}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !submitting) {
                    e.preventDefault();
                    setPaymentOption('pkr');
                    setErrorMsg(null);
                  }
                }}
                className="rounded-[24px] p-4 transition-colors cursor-pointer space-y-3.5"
                style={{
                  backgroundColor: 'var(--bg)',
                  border:
                    paymentOption === 'pkr'
                      ? '1.5px solid var(--accent)'
                      : '1px solid var(--border)',
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border"
                      style={{
                        borderColor:
                          paymentOption === 'pkr' ? 'var(--accent)' : 'var(--border)',
                        backgroundColor:
                          paymentOption === 'pkr' ? 'var(--accent)' : 'transparent',
                      }}
                    >
                      {paymentOption === 'pkr' && (
                        <Check className="h-3 w-3 text-white" strokeWidth={3} />
                      )}
                    </span>

                    <div className="min-w-0">
                      <div className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>
                        {t('plans.payWithMethods', { methods: PAYMENT_METHODS_PAIR_LABEL })}
                      </div>
                      <p className="mt-0.5 text-[13px]" style={{ color: 'var(--text-muted)' }}>
                        {t('plans.manuallyVerified24h')}
                      </p>
                    </div>
                  </div>

                  <span
                    className="shrink-0 text-[14px] font-semibold tabular-nums ltr-nums"
                    style={{ color: 'var(--text)' }}
                  >
                    {formatPKR(effectivePkr)}
                  </span>
                </div>

                {paymentOption === 'pkr' && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="space-y-3 border-t pt-3.5 cursor-default"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div className="grid grid-cols-2 gap-2">
                      {PAYMENT_METHODS_LIST.map((m) => {
                        const active = selectedPkrMethod === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setSelectedPkrMethod(m.id)}
                            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-semibold cursor-pointer"
                            style={
                              active
                                ? {
                                    backgroundColor: 'var(--card)',
                                    border: '1.5px solid var(--accent)',
                                    color: 'var(--text)',
                                  }
                                : {
                                    backgroundColor: 'var(--card)',
                                    border: '1px solid var(--border)',
                                    color: 'var(--text-muted)',
                                  }
                            }
                          >
                            <CreditCard className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                            <span>{m.displayName}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div
                      className="space-y-2.5 rounded-2xl p-3.5 text-[13px]"
                      style={{
                        backgroundColor: 'var(--card)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span style={{ color: 'var(--text-muted)' }}>{t('plans.exactAmount')}</span>
                        <span className="font-semibold tabular-nums ltr-nums" style={{ color: 'var(--accent)' }}>
                          {formatPKR(effectivePkr)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span style={{ color: 'var(--text-muted)' }}>
                          {t('plans.methodAccount', { method: activePkrConfig.displayName })}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span
                            className="font-semibold select-all tabular-nums ltr-nums"
                            style={{ color: 'var(--text)' }}
                          >
                            {activePkrConfig.accountNumber}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopy(activePkrConfig.accountNumber, 'accountNumber')
                            }
                            className="inline-flex min-h-[30px] items-center gap-1 rounded-full px-2.5 text-[12px] font-medium cursor-pointer"
                            style={{
                              backgroundColor: 'var(--bg)',
                              border: '1px solid var(--border)',
                              color: copiedField === 'accountNumber' ? 'var(--success)' : 'var(--text)',
                            }}
                          >
                            {copiedField === 'accountNumber' ? (
                              <>
                                <Check className="h-3 w-3" />
                                {t('common.copied')}
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                {t('common.copy')}
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span style={{ color: 'var(--text-muted)' }}>{t('plans.accountTitle')}</span>
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold select-all" style={{ color: 'var(--text)' }}>
                            {activePkrConfig.accountTitle}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopy(activePkrConfig.accountTitle, 'accountTitle')
                            }
                            className="inline-flex min-h-[30px] items-center gap-1 rounded-full px-2.5 text-[12px] font-medium cursor-pointer"
                            style={{
                              backgroundColor: 'var(--bg)',
                              border: '1px solid var(--border)',
                              color: copiedField === 'accountTitle' ? 'var(--success)' : 'var(--text)',
                            }}
                          >
                            {copiedField === 'accountTitle' ? (
                              <>
                                <Check className="h-3 w-3" />
                                {t('common.copied')}
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                {t('common.copy')}
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="pro-tid-input"
                        className="block ps-1 text-[13px] font-medium"
                        style={{ color: 'var(--text)' }}
                      >
                        {t('plans.transactionIdTid')}
                      </label>
                      <input
                        id="pro-tid-input"
                        type="text"
                        dir="ltr"
                        value={tidInput}
                        onChange={(e) => {
                          setTidInput(e.target.value);
                          if (errorMsg) setErrorMsg(null);
                        }}
                        placeholder={t('plans.tidPlaceholder')}
                        className="h-[48px] w-full rounded-full px-4 text-[14px] outline-none placeholder:text-[var(--placeholder)]"
                        style={{
                          backgroundColor: 'var(--card)',
                          border: '1px solid var(--border)',
                          color: 'var(--text)',
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-2xl px-3.5 py-2.5 text-[13px]"
              style={{
                backgroundColor: 'var(--tag-danger-bg)',
                border: '1px solid var(--danger-border)',
                color: 'var(--danger)',
              }}
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <p className="px-1 text-[12px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            {t('plans.refundPolicy')} {t('plans.agreeToTermsPrefix')}{' '}
            <Link
              to="/terms"
              onClick={onClose}
              className="underline"
              style={{ color: 'var(--accent)' }}
            >
              {t('settings.termsOfService')}
            </Link>{' '}
            {t('common.and')}{' '}
            <Link
              to="/privacy"
              onClick={onClose}
              className="underline"
              style={{ color: 'var(--accent)' }}
            >
              {t('settings.privacyPolicy')}
            </Link>
            .
          </p>
        </div>
      )}
    </SettingsSheet>
  );
}
