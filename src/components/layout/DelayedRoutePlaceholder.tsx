import { useEffect, useState } from 'react';
import { useLanguage } from '@/contexts/LanguageContext';

export const NAVIGATION_FEEDBACK_DELAY_MS = 280;

/** Used only when there is no revealed page to retain. Never show fake navigation. */
export function DelayedRoutePlaceholder() {
  const { t } = useLanguage();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), NAVIGATION_FEEDBACK_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div data-boardly-motion-static data-route-placeholder aria-busy="true"
      className="mx-auto min-h-24 w-full max-w-[1400px] px-5 py-4">
      {visible && (
        <div className="grid gap-2" role="status">
          <span className="sr-only">{t('common.loading')}</span>
          <span aria-hidden="true" className="block h-3 w-28 rounded-full bg-[var(--border)] opacity-60" />
          <span aria-hidden="true" className="block h-2 w-44 max-w-full rounded-full bg-[var(--border)] opacity-40" />
        </div>
      )}
    </div>
  );
}
