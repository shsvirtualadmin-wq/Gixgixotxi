import { SheetDismissGrip, dismissSlidingPanel } from '@/components/ui/SheetDismissGrip';
import React, { useEffect } from 'react';
import { buildPlansCatalog, annualPkrSavingsLabel } from '@/config/plans';
import { usePlansConfig } from '@/hooks/usePlansConfig';
import type { AiPlan } from '@/utils/aiMentorsLogic';
import { BoardlyAd } from '@/components/BoardlyAd';
import { useShowAds } from '@/hooks/useShowAds';

interface AiUpgradeSheetProps {
  open: boolean;
  reason: string;
  currentPlan?: AiPlan;
  onClose: () => void;
  onUpgrade: (targetTier: 'pro' | 'plus' | 'max') => void;
}

export const AiUpgradeSheet: React.FC<AiUpgradeSheetProps> = ({
  open,
  reason,
  currentPlan = 'free',
  onClose,
  onUpgrade,
}) => {
  const { config } = usePlansConfig();
  const { showAds } = useShowAds();
  const catalog = buildPlansCatalog(config);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // Never show an upgrade sheet to Max users
  if (!open || currentPlan === 'max') return null;

  const targetTier: 'pro' | 'plus' | 'max' =
    currentPlan === 'plus' ? 'max' : currentPlan === 'pro' ? 'plus' : 'pro';
  const monthlyPlan =
    targetTier === 'max'
      ? catalog.max_monthly
      : targetTier === 'plus'
        ? catalog.plus_monthly
        : catalog.pro_monthly;
  const annualPlan =
    targetTier === 'max'
      ? catalog.max_annual
      : targetTier === 'plus'
        ? catalog.plus_annual
        : catalog.pro_annual;

  const targetCredits =
    targetTier === 'max'
      ? config.max.aiCreditsPerMonth
      : targetTier === 'plus'
        ? config.plus.aiCreditsPerMonth
        : config.pro.aiCreditsPerMonth;

  const benefits =
    targetTier === 'max'
      ? [
          `${config.max.aiCreditsPerMonth.toLocaleString()} AI Mentor credits every month`,
          '120 tests/day, 50 posts/day, 1,000 chat messages/day, and 10 PDF downloads/hour',
          '500 saved questions, 1 year of history, and priority support',
        ]
      : targetTier === 'plus'
        ? [
            `${config.plus.aiCreditsPerMonth.toLocaleString()} AI Mentor credits every month`,
            '60 tests/day, 25 posts/day, 500 chat messages/day, and 5 PDF downloads/hour',
            `Need even more? Boardly Max gives ${config.max.aiCreditsPerMonth.toLocaleString()} credits/month`,
          ]
        : [
            `${config.pro.aiCreditsPerMonth.toLocaleString()} AI Mentor credits every month`,
            'Unlock Deep & Max thinking plus 30 tests/day and 2 PDF downloads/hour',
            `Need more? Pro gives ${config.plus.aiCreditsPerMonth.toLocaleString()}/mo and Max gives ${config.max.aiCreditsPerMonth.toLocaleString()}/mo`,
          ];

  const savingsBadge = annualPkrSavingsLabel(annualPlan);
  const priceSummary = `PKR ${monthlyPlan.price_pkr.toLocaleString()}/month · Or PKR ${annualPlan.price_pkr.toLocaleString()}/year${savingsBadge ? ` (${savingsBadge})` : ''} · or ${monthlyPlan.price_kobans.toLocaleString()} Kobans`;
  const targetLabel =
    targetTier === 'max' ? 'Boardly Max' : targetTier === 'plus' ? 'Boardly Pro' : 'Boardly Plus';

  return (
    <div
      className="fixed inset-0 z-[10060] flex items-end lg:items-center justify-center p-3 pb-[calc(14px+env(safe-area-inset-bottom,0px))] lg:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Upgrade to ${targetLabel}`}
    >
      <div
        className="fixed inset-0 bg-[var(--overlay-scrim)] backdrop-blur-[2px]"
        onClick={event => dismissSlidingPanel(event.currentTarget.parentElement?.querySelector('[data-boardly-swipe-panel]') ?? null, onClose)}
        aria-hidden="true"
      />
      <div data-boardly-swipe-panel="enter" className="relative z-10 w-full max-w-[440px] max-h-[88dvh] overflow-y-auto overscroll-contain rounded-[12px] bg-[var(--surface)]">
        <SheetDismissGrip label="Close upgrade offer" onDismiss={onClose} />
        {showAds ? (
          <BoardlyAd
            variant="popup"
            accent={targetTier === 'pro' ? 'purple-pink' : 'indigo-blue'}
            illustrationId={targetTier === 'pro' ? 'girl-laptop' : 'girl-celebrating'}
            chip={targetLabel.toUpperCase()}
            headline={`Get ${targetCredits.toLocaleString()} AI Mentor credits/month`}
            description={reason}
            highlights={benefits}
            metaNote={priceSummary}
            ctaLabel={`Upgrade to ${targetLabel.replace('Boardly ', '')}`}
            onAction={() => onUpgrade(targetTier)}
            infoText="Boardly upgrade prompt shown when monthly AI Mentor credits or Deep/Max thinking limits are reached."
          />
        ) : (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-[var(--text)] shadow-2xl space-y-3">
            <h3 className="text-base font-bold">Monthly AI Mentor limit reached</h3>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{reason}</p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] rounded-xl border border-[var(--border)] px-4 py-2 text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-2)] cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => onUpgrade(targetTier)}
                className="min-h-[40px] rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Upgrade
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
