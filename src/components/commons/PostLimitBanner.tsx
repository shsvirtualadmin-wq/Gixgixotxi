import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  POST_LIMITS,
  type DailyPostQuotaStatus,
} from '@/config/postLimits';
import { BOARDLY_PLANS } from '@/lib/planTier';
import { BoardlyAd } from '@/components/BoardlyAd';
import { useShowAds } from '@/hooks/useShowAds';
import { useLanguage } from '@/contexts/LanguageContext';

interface PostLimitBannerProps {
  quota: DailyPostQuotaStatus;
  /** Optional callback invoked right before navigating to /dashboard/plan (e.g. close modal) */
  onBeforeNavigate?: () => void;
  /** Compact inline style for profile composer vs fuller banner for modal */
  variant?: 'modal' | 'inline';
  className?: string;
}

export const PostLimitBanner: React.FC<PostLimitBannerProps> = ({
  quota,
  onBeforeNavigate,
  variant = 'modal',
  className = '',
}) => {
  const navigate = useNavigate();
  const { showAds } = useShowAds();
  const { t, formatNumber } = useLanguage();

  const handleUpgrade = (target: 'pro' | 'plus' | 'max') => {
    onBeforeNavigate?.();
    navigate(`/dashboard/plan#boardly-${target}-card`);
  };

  const limit = quota.limit ?? POST_LIMITS[quota.plan] ?? POST_LIMITS.free;
  const remaining = quota.remaining ?? Math.max(0, limit - quota.usedToday);
  const planLabel = BOARDLY_PLANS[quota.plan].name;
  const upgradeTarget: 'pro' | 'plus' | 'max' | null = quota.upgradeTarget;

  // Limit Reached: always show exact numeric cap, reset countdown, and an Upgrade button (when below Max)
  if (quota.limitReached) {
    const reachedHeadline = `Daily post limit reached (${formatNumber(quota.usedToday)}/${formatNumber(limit)} posts on ${planLabel})`;
    const resetText = t('test.resetsIn', {
      time: `${quota.resetCountdown} (${quota.resetTimeLabel})`,
    });
    const upgradeDesc =
      upgradeTarget === 'pro'
        ? `Upgrade to Pro (${POST_LIMITS.pro}/day), Plus (${POST_LIMITS.plus}/day), or Max (${POST_LIMITS.max}/day) for more daily posts.`
        : upgradeTarget === 'plus'
          ? `Upgrade to Plus (${POST_LIMITS.plus}/day) or Max (${POST_LIMITS.max}/day) for more daily posts.`
          : upgradeTarget === 'max'
            ? `Upgrade to Max (${POST_LIMITS.max}/day) for the highest daily post limit.`
            : 'Your daily post limit resets automatically at 12:00 AM PKT.';

    if (!showAds || !upgradeTarget) {
      return (
        <div
          role="alert"
          className={`my-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 text-xs text-[var(--text)] flex flex-wrap items-center justify-between gap-3 ${className}`}
        >
          <div className="space-y-0.5 min-w-0">
            <div className="font-bold">{reachedHeadline}</div>
            <div className="text-[var(--text-muted)]">
              {upgradeDesc} {resetText}
            </div>
          </div>
          {upgradeTarget && (
            <button
              type="button"
              onClick={() => handleUpgrade(upgradeTarget)}
              className="shrink-0 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-bold text-white cursor-pointer hover:opacity-95"
            >
              Upgrade
            </button>
          )}
        </div>
      );
    }

    const upgradeLabel =
      upgradeTarget === 'max'
        ? `Upgrade to Max (${POST_LIMITS.max}/day)`
        : upgradeTarget === 'plus'
          ? `Upgrade to Plus (${POST_LIMITS.plus}/day)`
          : `Upgrade to Pro (${POST_LIMITS.pro}/day)`;

    return (
      <div role="alert" className={`my-2 ${className}`}>
        <BoardlyAd
          variant="banner"
          accent={upgradeTarget === 'pro' ? 'teal-purple' : 'indigo-blue'}
          illustrationId="girl-laptop"
          chip={t('commons.dailyLimitReached')}
          headline={reachedHeadline}
          description={upgradeDesc}
          metaNote={resetText}
          ctaLabel={upgradeLabel}
          onAction={() => handleUpgrade(upgradeTarget)}
          dismissible={false}
          infoText={t('settings.resetsAtMidnight')}
        />
      </div>
    );
  }

  const isLow = remaining <= 2;

  // Under limit — inline variant (Profile composer)
  if (variant === 'inline') {
    return (
      <div className={`flex flex-wrap items-center gap-2 text-[11.5px] ${className}`}>
        <span
          className={`font-semibold font-inter-num ${
            isLow ? 'text-amber-500' : 'text-[var(--text-muted)]'
          }`}
        >
          {t('commons.postsLeftToday', {
            remaining: formatNumber(remaining),
            limit: formatNumber(limit),
          })}{' '}
          · {planLabel}
        </span>
        {isLow && upgradeTarget && (
          <button
            type="button"
            onClick={() => handleUpgrade(upgradeTarget)}
            className="font-bold text-[var(--accent)] hover:underline cursor-pointer"
          >
            {t('common.upgrade')}
          </button>
        )}
      </div>
    );
  }

  // Under limit — modal variant (PostingWizardModal)
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] ${className}`}
    >
      <div className="flex items-center gap-2 min-w-0 text-xs">
        <span
          className={`font-bold font-inter-num ${
            isLow ? 'text-amber-500' : 'text-[var(--text)]'
          }`}
        >
          {t('commons.postsLeftToday', {
            remaining: formatNumber(remaining),
            limit: formatNumber(limit),
          })}
        </span>
        <span className="text-[var(--text-muted)]">· {planLabel}</span>
      </div>
      <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
        <span>{t('commons.resetsLabel', { time: quota.resetTimeLabel })}</span>
        {isLow && upgradeTarget && (
          <button
            type="button"
            onClick={() => handleUpgrade(upgradeTarget)}
            className="font-bold text-[#D71921] dark:text-[#ff6b72] hover:underline cursor-pointer"
          >
            {t('common.upgrade')}
          </button>
        )}
      </div>
    </div>
  );
};
