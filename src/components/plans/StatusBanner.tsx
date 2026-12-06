import { Zap, Clock, AlertTriangle, CheckCircle2, XCircle, Sparkles } from 'lucide-react';
import {
  buildPlansCatalog,
  getProStatusSummary,
  type UnifiedPlanStatusResult,
} from '@/config/plans';
import { usePlansConfig } from '@/hooks/usePlansConfig';
import { formatPaymentMethodLabel } from '@/constants/branding';
import type { PaymentRequest } from '@/types';
import { useLanguage } from '@/contexts/LanguageContext';
import { formatPlanLabel } from '@/lib/planTier';
import { PlanSeal } from '@/components/ui/PlanSeal';

export interface StatusBannerProps {
  planId: 'free' | 'pro' | 'plus' | 'max' | 'crew';
  planExpiresAtRaw?: unknown;
  planStatus?: UnifiedPlanStatusResult;
  pendingProRequest?: PaymentRequest | null;
  latestRejectedProRequest?: PaymentRequest | null;
  onUpgradeOrExtend: () => void;
  onUpgradeToPlus?: () => void;
  onUpgradeToMax?: () => void;
  compact?: boolean;
}

/**
 * Clean 1px-bordered StatusBanner shown on billing views.
 * Uses the unified plan status so it always agrees with the header chip and plan locks:
 * - Max active: shows Boardly Max active-until date.
 * - Plus active: shows Boardly Plus active-until date + optional "Upgrade to Max" button.
 * - Pro active: shows Boardly Pro active-until date + "Upgrade to Plus" button.
 * - Pending: shows pending verification status with no buy button.
 * - Free: shows "Upgrade to Pro" button.
 */
export function StatusBanner({
  planId,
  planExpiresAtRaw,
  planStatus,
  pendingProRequest,
  latestRejectedProRequest,
  onUpgradeOrExtend,
  onUpgradeToPlus,
  onUpgradeToMax,
  compact = false,
}: StatusBannerProps) {
  const { config: plansConfig } = usePlansConfig();
  const { t, formatPKR, formatNumber } = useLanguage();
  const catalog = buildPlansCatalog(plansConfig);

  const proSummary = getProStatusSummary(
    planStatus
      ? {
          plan: planStatus.isPersonalMax
            ? 'max'
            : planStatus.isPersonalPlus
              ? 'plus'
              : planStatus.isPersonalPro
                ? 'pro'
                : 'free',
          isPremium: planStatus.isPersonalPro,
          proPlanId: planStatus.planId,
          planExpiresAt: planStatus.expiryMs ?? planExpiresAtRaw,
          isSuperAdmin: planStatus.isSuperAdmin,
        }
      : planExpiresAtRaw
  );

  const isMaxActive = planStatus
    ? planStatus.isPersonalMax || planStatus.isSuperAdmin
    : planId === 'max';
  const isPlusActive = planStatus
    ? (planStatus.isPersonalPlus && !isMaxActive)
    : planId === 'plus' || (proSummary.isPersonalPlus && !isMaxActive);
  const isProActive = planStatus
    ? planStatus.state === 'active'
    : planId === 'pro' || planId === 'plus' || planId === 'max' || proSummary.isActive;
  const isPending = planStatus ? planStatus.state === 'pending' : Boolean(pendingProRequest);
  const canUpgradeFreeToPro = !isProActive && !isPending;
  const canUpgradeProToPlus =
    isProActive && !isPlusActive && !isMaxActive && !isPending && !planStatus?.isSuperAdmin;
  const canUpgradePlusToMax =
    isPlusActive && !isMaxActive && !isPending && !planStatus?.isSuperAdmin;
  const monthlyPricePkr = catalog.pro_monthly.price_pkr;

  const activeTier = isMaxActive ? 'max' : isPlusActive ? 'plus' : isProActive ? 'pro' : 'free';

  const badgeLabel = isMaxActive
    ? planStatus?.planName || formatPlanLabel('max')
    : isPlusActive
      ? planStatus?.planName || formatPlanLabel('plus')
      : isProActive
        ? planStatus?.planName || formatPlanLabel('pro')
        : isPending
          ? t('plans.verificationPending')
          : t('plans.freeTier');

  const statusPillText =
    planStatus?.state === 'active' && planStatus.expiryFormatted
      ? planStatus.expiryFormatted.startsWith('Active') || planStatus.expiryFormatted === 'Unlimited'
        ? planStatus.timeLeftLabel || planStatus.expiryFormatted
        : planStatus.timeLeftLabel
          ? t('plans.activeUntilWithTime', {
              date: planStatus.expiryFormatted,
              timeLeft: planStatus.timeLeftLabel,
            })
          : t('plans.activeUntil', { date: planStatus.expiryFormatted })
      : proSummary.statusText;

  return (
    <div className="space-y-3">
      <div
        className={`rounded-[22px] bg-[var(--card)] border ${
          isMaxActive
            ? 'border-[#6f6bff]/55 shadow-[0_10px_30px_rgba(111,107,255,0.12)]'
            : isPlusActive
              ? 'border-[#ff6bb0]/50 shadow-[0_10px_30px_rgba(255,107,176,0.1)]'
              : isProActive
                ? 'border-[#34e8b0]/50 shadow-[0_10px_30px_rgba(52,232,176,0.09)]'
                : isPending
                  ? 'border-amber-500/35'
                  : 'border-[var(--border)]'
        } ${compact ? 'p-4' : 'p-4 sm:p-5'} flex flex-col sm:flex-row sm:items-center justify-between gap-4`}
      >
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono text-[10px] uppercase tracking-widest text-[var(--muted)]">
              {t('plans.currentPlan')}
            </span>
            <span
              className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase px-2.5 py-0.5 rounded-md font-bold border"
              style={
                isMaxActive
                  ? {
                      borderColor: 'rgba(111, 107, 255, 0.45)',
                      backgroundColor: 'rgba(111, 107, 255, 0.14)',
                      color: '#6f6bff',
                    }
                  : isPlusActive
                    ? {
                        borderColor: 'rgba(255, 107, 176, 0.45)',
                        backgroundColor: 'rgba(255, 107, 176, 0.14)',
                        color: '#e11d74',
                      }
                    : isProActive
                      ? {
                          borderColor: 'rgba(52, 232, 176, 0.45)',
                          backgroundColor: 'rgba(52, 232, 176, 0.14)',
                          color: '#0a8f8a',
                        }
                      : isPending
                        ? {
                            borderColor: 'rgba(245, 158, 11, 0.4)',
                            backgroundColor: 'rgba(245, 158, 11, 0.1)',
                            color: '#f59e0b',
                          }
                        : {
                            borderColor: 'var(--border)',
                            backgroundColor: 'var(--surface-2)',
                            color: 'var(--text)',
                          }
              }
            >
              {activeTier !== 'free' ? (
                <PlanSeal tier={activeTier} size={14} />
              ) : isPending ? (
                <Clock size={11} />
              ) : null}
              <span>{badgeLabel}</span>
            </span>

            {isProActive && statusPillText && (
              <span
                className={`inline-flex items-center gap-1 text-[11px] font-mono px-2.5 py-0.5 rounded-md border ${
                  proSummary.isExpiringSoon
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-500 font-semibold'
                    : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500 font-medium'
                }`}
              >
                {proSummary.isExpiringSoon ? (
                  <AlertTriangle size={11} />
                ) : (
                  <CheckCircle2 size={11} />
                )}
                <span>{statusPillText}</span>
              </span>
            )}
          </div>

          <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed">
            {isMaxActive ? (
              <span>
                Boardly Max is active with {formatNumber(plansConfig.max.aiCreditsPerMonth)} AI credits/month, 120 tests/day, and 10 PDF downloads/hour.
              </span>
            ) : isPlusActive ? (
              <span>
                Boardly Plus is active with {formatNumber(plansConfig.plus.aiCreditsPerMonth)} AI credits/month, 60 tests/day, and 5 PDF downloads/hour.
              </span>
            ) : isProActive ? (
              <span>
                Boardly Pro is active with {formatNumber(plansConfig.pro.aiCreditsPerMonth)} AI credits/month, 30 tests/day, and 2 PDF downloads/hour.
              </span>
            ) : isPending ? (
              <span>{t('plans.bannerPending')}</span>
            ) : (
              <span>
                Free tier includes {formatNumber(plansConfig.free.aiCreditsPerMonth)} AI credits/month and 10 tests/day.
              </span>
            )}
          </p>
        </div>

        {canUpgradeFreeToPro && (
          <button
            type="button"
            onClick={onUpgradeOrExtend}
            style={{ background: 'linear-gradient(135deg, #34e8b0, #0a8f8a)' }}
            className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl text-[#FFFFFF] font-heading font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 shrink-0 transition-all duration-200 hover:brightness-105 cursor-pointer"
          >
            <Zap size={15} className="shrink-0 text-[#FFFFFF]" />
            <span className="text-[#FFFFFF] ltr-nums">
              {t('plans.upgradeToProPrice', { price: formatPKR(monthlyPricePkr) })}
            </span>
          </button>
        )}

        {canUpgradeProToPlus && onUpgradeToPlus && (
          <button
            type="button"
            onClick={onUpgradeToPlus}
            style={{
              background: 'linear-gradient(135deg, #ff6bb0, #b81fd6)',
              color: '#FFFFFF',
            }}
            className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl text-[#FFFFFF] font-heading font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 shrink-0 hover:brightness-105 transition-all duration-200 cursor-pointer"
          >
            <Sparkles size={15} className="shrink-0 text-[#FFFFFF]" />
            <span className="text-[#FFFFFF]">{t('plans.upgradeToPlus')}</span>
          </button>
        )}

        {canUpgradePlusToMax && onUpgradeToMax && (
          <button
            type="button"
            onClick={onUpgradeToMax}
            style={{
              background: 'linear-gradient(135deg, #5ee7ff, #4f46e5 55%, #a855f7)',
              color: '#FFFFFF',
            }}
            className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl text-[#FFFFFF] font-heading font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 shrink-0 hover:brightness-105 transition-all duration-200 cursor-pointer"
          >
            <Sparkles size={15} className="shrink-0 text-[#FFFFFF]" />
            <span className="text-[#FFFFFF]">Upgrade to Max</span>
          </button>
        )}
      </div>

      {!planStatus && pendingProRequest && (
        <div className="rounded-[18px] bg-amber-500/10 border border-amber-500/35 p-3.5 sm:p-4 flex items-start gap-3">
          <Clock size={18} className="text-amber-500 shrink-0 mt-0.5" />
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="font-heading font-bold text-xs sm:text-sm text-[var(--text)]">
                {t('plans.paymentVerifyingTitle')}
              </p>
              <span className="font-mono text-[10px] uppercase px-2 py-0.5 rounded bg-amber-500/20 text-amber-500 font-bold">
                {t('plans.pendingVerification')}
              </span>
            </div>
            <p className="text-xs text-[var(--muted)]">
              {pendingProRequest.planName ||
                (String(pendingProRequest.plan || '').startsWith('max')
                  ? 'Boardly Max'
                  : String(pendingProRequest.plan || '').startsWith('plus')
                    ? 'Boardly Plus'
                    : 'Boardly Pro')}{' '}
              · <span className="ltr-nums">{formatPKR(pendingProRequest.amount_pkr ?? pendingProRequest.amount)}</span>{' '}
              {t('plans.viaMethod', { method: formatPaymentMethodLabel(pendingProRequest.method) })} · TID:{' '}
              <span className="font-mono font-semibold text-[var(--text)] ltr-nums">
                {pendingProRequest.TID || pendingProRequest.transactionId}
              </span>
            </p>
          </div>
        </div>
      )}

      {!isProActive && !isPending && latestRejectedProRequest && (
        <div className="rounded-[18px] bg-red-500/10 border border-red-500/35 p-3.5 sm:p-4 flex items-start gap-3">
          <XCircle size={18} className="text-red-500 shrink-0 mt-0.5" />
          <div className="space-y-1 min-w-0 flex-1">
            <p className="font-heading font-bold text-xs sm:text-sm text-[var(--text)]">
              {t('plans.previousPaymentRejected')}
            </p>
            <p className="text-xs text-[var(--muted)]">
              {t('plans.reasonLabel')}{' '}
              <span className="text-[var(--text)] font-medium">
                {latestRejectedProRequest.rejectionReason || t('plans.defaultRejectionReason')}
              </span>{' '}
              (<span className="ltr-nums">TID: {latestRejectedProRequest.TID || latestRejectedProRequest.transactionId}</span>)
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
