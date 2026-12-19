import { useLanguage } from '@/contexts/LanguageContext';
import { useAiCredits } from '@/hooks/useAiCredits';
import { SettingsProgressRow } from './SettingsRow';

export function SettingsAiUsageRow({ fallbackLimit }: { fallbackLimit: number }) {
  const { t, formatNumber } = useLanguage();
  const aiCredits = useAiCredits();
  const monthlyLimit = aiCredits.limit > 0 ? aiCredits.limit : fallbackLimit;
  const remaining = Math.max(0, Math.min(aiCredits.remaining, monthlyLimit));
  return (
    <SettingsProgressRow
      label={t('settings.aiCreditsRemaining')}
      percentRemaining={Math.max(0, Math.min(100, Math.round((remaining / Math.max(1, monthlyLimit)) * 100)))}
      rightText={`${formatNumber(remaining)} / ${formatNumber(monthlyLimit)}`}
      resetsText={t('test.resetsIn', { time: aiCredits.resetCountdown })}
    />
  );
}
