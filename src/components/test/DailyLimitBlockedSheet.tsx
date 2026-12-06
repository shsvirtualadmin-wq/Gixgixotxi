import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  DAILY_TEST_LIMITS,
  FREE_DAILY_TESTS,
  getDailyTestLimitForPlan,
} from '@/constants/limits';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { GuestProBlockedView } from '@/components/plans/GuestProBlockedView';
import { BoardlyAd } from '@/components/BoardlyAd';
import type { PlanTier } from '@/lib/planTier';

interface DailyLimitBlockedSheetProps {
  isOpen: boolean;
  onClose: () => void;
  testsUsed?: number;
  dailyLimit?: number;
  planTier?: PlanTier;
}

export function DailyLimitBlockedSheet({
  isOpen,
  onClose,
  testsUsed,
  dailyLimit,
  planTier,
}: DailyLimitBlockedSheetProps) {
  const navigate = useNavigate();
  const effectivePlan = useEffectivePlan();
  const { isGuest } = useAuth();
  const { t } = useLanguage();
  const [countdownText, setCountdownText] = useState('');

  const resolvedTier: PlanTier = planTier ?? effectivePlan.plan;
  const resolvedLimit = dailyLimit ?? getDailyTestLimitForPlan(resolvedTier);
  const resolvedUsed = testsUsed ?? resolvedLimit;

  // PKT (UTC+5) Midnight Reset Timer
  useEffect(() => {
    function calculateTimeToPktMidnight() {
      const now = new Date();
      const pktOffsetMinutes = 5 * 60;
      const localOffsetMinutes = now.getTimezoneOffset();
      const pktNow = new Date(now.getTime() + (pktOffsetMinutes + localOffsetMinutes) * 60 * 1000);

      const midnight = new Date(pktNow);
      midnight.setHours(24, 0, 0, 0);

      const diffMs = midnight.getTime() - pktNow.getTime();
      const hrs = Math.floor(diffMs / (1000 * 60 * 60));
      const mins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));

      setCountdownText(t('test.resetsIn', { time: `${hrs}h ${mins}m` }));
    }

    calculateTimeToPktMidnight();
    const interval = setInterval(calculateTimeToPktMidnight, 60000);
    return () => clearInterval(interval);
  }, [t]);

  // Only SuperAdmins bypass daily test limits completely
  if (!isOpen || effectivePlan.isSuperAdmin) return null;

  if (isGuest) {
    return <GuestProBlockedView variant="sheet" onClose={onClose} />;
  }

  const nextUpgradeDesc =
    resolvedTier === 'free'
      ? `You have completed ${resolvedUsed}/${resolvedLimit || FREE_DAILY_TESTS} Free tests today. Upgrade to Pro (${DAILY_TEST_LIMITS.pro}/day), Plus (${DAILY_TEST_LIMITS.plus}/day), or Max (${DAILY_TEST_LIMITS.max}/day) for higher daily quotas.`
      : resolvedTier === 'pro'
        ? `You have completed ${resolvedUsed}/${resolvedLimit} Pro tests today. Upgrade to Plus (${DAILY_TEST_LIMITS.plus}/day) or Max (${DAILY_TEST_LIMITS.max}/day) for higher daily quotas.`
        : resolvedTier === 'plus'
          ? `You have completed ${resolvedUsed}/${resolvedLimit} Plus tests today. Upgrade to Max (${DAILY_TEST_LIMITS.max}/day) for the highest daily quota.`
          : `You have completed ${resolvedUsed}/${resolvedLimit} Max tests today. Your daily quota resets automatically at midnight PKT.`;

  const ctaLabel =
    resolvedTier === 'free'
      ? t('plans.upgradeToPro')
      : resolvedTier === 'pro'
        ? 'Upgrade to Plus'
        : resolvedTier === 'plus'
          ? 'Upgrade to Max'
          : 'View Plans';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center overlay-blur bg-[var(--overlay-scrim)] backdrop-blur-md p-3 pb-[calc(14px+env(safe-area-inset-bottom,0px))] sm:p-4 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[88dvh] overflow-y-auto overscroll-contain rounded-[12px]"
        onClick={(e) => e.stopPropagation()}
      >
        <BoardlyAd
          variant="popup"
          accent="magenta-orange"
          illustrationId="boy-laptop"
          chip={t('dashboard.dailyLimits')}
          headline={t('test.dailyLimitTitle')}
          description={nextUpgradeDesc}
          metaNote={countdownText || t('settings.resetsAtMidnight')}
          ctaLabel={ctaLabel}
          onAction={() => {
            onClose();
            navigate('/dashboard/plans');
          }}
          onDismiss={onClose}
          dismissible
          infoText={t('settings.resetsAtMidnight')}
        />
      </div>
    </div>
  );
}

export default DailyLimitBlockedSheet;
