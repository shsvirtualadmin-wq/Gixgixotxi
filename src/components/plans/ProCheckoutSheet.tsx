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
  Zap,
} from 'lucide-react';
import './ProCheckoutSheet.css';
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
  annualPkrSavingsLabel,
  getProPlanById,
  evaluatePlanPurchaseEligibility,
  type ProPlanId,
} from '@/config/plans';
import {
  getPlanTierFromPlanId,
  type PaidPlanTier,
} from '@/lib/planTier';
import {
  PAYMENT_METHODS_LIST,
  type PaymentMethodId,
} from '@/constants/branding';
import {
  purchaseProWithKobans,
  submitProPaymentRequest,
  mapPlanActivationError,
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
 * Boardly Pro, Boardly Plus & Boardly Max Checkout Sheet built on SettingsSheet.
 * Supports Monthly/Annual switching, Kobans instant activation, JazzCash/Opay manual TID payment,
 * Pro-to-Plus unused Pro day credit preview, renewal, and downgrade purchase guard.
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

  const [selectedPlanId, setSelectedPlanId] = useState<ProPlanId>(initialPlanId);
  const [paymentOption, setPaymentOption] = useState<'kobans' | 'pkr' | null>(null);
  const [selectedPkrMethod, setSelectedPkrMethod] = useState<PaymentMethodId>('jazzcash');
  const [tidInput, setTidInput] = useState('');
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => `plan_chk_${Date.now()}`);

  const [completedState, setCompletedState] = useState<{
    mode: 'kobans' | 'pkr';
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

  const handleSelectPlan = (nextPlanId: ProPlanId) => {
    if (submitting || nextPlanId === selectedPlanId) return;
    setTidInput('');
    setSelectedPlanId(nextPlanId);
    setErrorMsg(null);
    setIdempotencyKey(
      `plan_chk_${nextPlanId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    );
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
      ? 'Boardly Pro'
      : 'Boardly Plus';
  const tierPlanPair: [ProPlanId, ProPlanId] = isMaxCheckout
    ? ['max_monthly', 'max_annual']
    : isPlusCheckout
      ? ['plus_monthly', 'plus_annual']
      : ['pro_monthly', 'pro_annual'];

  const eligibility = useMemo(
    () => evaluatePlanPurchaseEligibility(planStatus, plan.id, plansConfig),
    [planStatus, plan.id, plansConfig]
  );

  const effectiveDurationDays = plan.duration_days;
  const effectivePkr = plan.price_pkr;
  const effectiveKobans = plan.price_kobans;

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

  useEffect(() => {
    if (open && !submitting && !completedState && paymentOption === 'kobans' && isBalanceReady && !hasEnoughKobans) {
      setPaymentOption('pkr');
    }
  }, [open, submitting, completedState, paymentOption, isBalanceReady, hasEnoughKobans]);

  const activePkrConfig = useMemo(
    () =>
      PAYMENT_METHODS_LIST.find((m) => m.id === selectedPkrMethod) ||
      PAYMENT_METHODS_LIST[0],
    [selectedPkrMethod]
  );

  if (open && isGuest) {
    return <GuestProBlockedView variant="sheet" onClose={onClose} />;
  }

  const handleCopy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      setErrorMsg('Copy unavailable. Select the account details to copy them manually.');
      return;
    }
    setCopiedField(label);
    window.setTimeout(() => setCopiedField(null), 1800);
  };

  const isLocked =
    !completedState && (hasPendingProRequest || planStatus.state === 'pending' || !eligibility.allowed);

  const cleanTid = tidInput.trim();
  const isSubmitDisabled =
    submitting ||
    !paymentOption ||
    (paymentOption === 'kobans' && !hasEnoughKobans) ||
    (paymentOption === 'pkr' && (hasPendingProRequest || cleanTid.length < 5));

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
      dismissDisabled={submitting}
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

          {completedState.mode === 'kobans' ? (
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
                        ? 'Boardly Pro'
                        : 'Boardly Plus',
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
                            ? 'Boardly Pro'
                            : 'Boardly Plus'),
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
                  planName: completedState.planName || 'Boardly Plus',
                })}
              </p>
            </div>
          )}

          <div className="pt-2">
            {completedState.mode === 'kobans' ? (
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
        <div className="checkout-body space-y-4">
          <div className="checkout-cycles" role="group" aria-label={t('plans.choosePassDuration')}>
            {tierPlanPair.map(pid => {
              const option = catalog[pid];
              const annual = option.slug === 'annual';
              const savings = annual && annualPkrSavingsLabel(option);
              return (
                <button key={pid} type="button" disabled={submitting}
                  aria-pressed={selectedPlanId === pid} onClick={() => handleSelectPlan(pid)}>
                  <span>{annual ? 'Yearly' : t('plans.monthly')}</span>
                  <strong>{formatPKR(option.price_pkr)}</strong>
                  <del className="ny-list-price">{formatPKR(option.sale_original_price_pkr ?? option.price_pkr)}</del>
                  {savings && <small>{savings}</small>}
                </button>
              );
            })}
          </div>

          <div className="checkout-receipt" aria-live="polite">
            <div className="ny-checkout-saving">
              <span>New Year 2027 · 10% off</span>
              <del>{paymentOption === 'kobans'
                ? `${formatNumber(plan.sale_original_price_kobans ?? effectiveKobans)} Kobans`
                : formatPKR(plan.sale_original_price_pkr ?? effectivePkr)}</del>
            </div>
            <div className="checkout-total">
              <span>{t('plans.exactAmount')}</span>
              <strong key={selectedPlanId + paymentOption}>
                {paymentOption === 'kobans' ? `${formatNumber(effectiveKobans)} Kobans` : formatPKR(effectivePkr)}
              </strong>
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

          <section className="space-y-3">
            <h3 className="text-[15px] font-bold">{t('plans.paymentMethod')}</h3>
            <div className="checkout-methods" role="group" aria-label={t('plans.paymentMethod')}>
              <button type="button" disabled={submitting || !hasEnoughKobans}
                aria-pressed={paymentOption === 'kobans'}
                onClick={() => { setPaymentOption('kobans'); setErrorMsg(null); }}>
                <KobanIcon size={19} decorative />
                Kobans
              </button>
              {PAYMENT_METHODS_LIST.map(method => (
                <button key={method.id} type="button" disabled={submitting}
                  aria-pressed={paymentOption === 'pkr' && selectedPkrMethod === method.id}
                  onClick={() => {
                    if (method.id !== selectedPkrMethod) setTidInput('');
                    setSelectedPkrMethod(method.id);
                    setPaymentOption('pkr');
                    setCopiedField(null);
                    setErrorMsg(null);
                  }}>
                  <CreditCard size={19} />
                  {method.displayName}
                </button>
              ))}
            </div>
            <div className="checkout-balance">
              <span>{t('plans.yourBalanceLabel')} {isBalanceReady ? `${formatNumber(safeBalance)} Kobans` : t('plans.loadingKobansBalance')}</span>
              {paymentOption === 'kobans' && hasEnoughKobans && (
                <strong>{t('plans.instant')} · {t('plans.afterBalance', { amount: formatNumber(balanceAfterKobans) })}</strong>
              )}
              {paymentOption !== 'kobans' && <span>{formatNumber(effectiveKobans)} Kobans · {plan.name}</span>}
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

            {paymentOption === 'pkr' && (
              <div className="checkout-transfer space-y-3">
                <p className="flex items-center gap-2 text-[13px] text-[var(--text-muted)]">
                  <Clock size={15} /> {t('plans.manuallyVerified24h')}
                </p>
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
                    disabled={submitting}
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
          </section>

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
