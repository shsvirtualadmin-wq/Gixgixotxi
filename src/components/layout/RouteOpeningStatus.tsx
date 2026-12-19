import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useLanguage } from '@/contexts/LanguageContext';
import { NAVIGATION_FEEDBACK_DELAY_MS } from './DelayedRoutePlaceholder';

/**
 * React keeps the old screen visible while a lazy route suspends. The browser
 * history changes before React commits it; surface that gap without capturing
 * clicks, blocking the screen, or changing how the router navigates.
 */
export function RouteOpeningStatus() {
  const location = useLocation();
  const { t } = useLanguage();
  const committed = useRef(location);
  const [pendingKey, setPendingKey] = useState<string | null>(null);

  useLayoutEffect(() => {
    committed.current = location;
    setPendingKey(null);
  }, [location]);

  useEffect(() => {
    let show: number | undefined;
    let reset: number | undefined;
    const clear = () => {
      window.clearTimeout(show);
      window.clearTimeout(reset);
    };
    const onEntryChange = () => {
      clear();
      const key: unknown = window.history.state?.key;
      const previous = committed.current;
      if (typeof key !== 'string' || previous.key === key ||
          window.location.pathname === previous.pathname) {
        setPendingKey(null);
        return;
      }

      show = window.setTimeout(() => {
        if (window.history.state?.key !== key || committed.current.key === key) return;
        setPendingKey(key);
        reset = window.setTimeout(() => {
          setPendingKey(current => current === key ? null : current);
        }, 12_000);
      }, NAVIGATION_FEEDBACK_DELAY_MS);
    };
    // Older browsers still use the normal router; don't intercept their links
    // or monkey-patch history to provide a cosmetic status.
    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    navigation?.addEventListener('currententrychange', onEntryChange);
    return () => {
      clear();
      navigation?.removeEventListener('currententrychange', onEntryChange);
    };
  }, []);

  if (!pendingKey || pendingKey === location.key) return null;
  return (
    <div
      data-route-opening
      role="status"
      className="pointer-events-none fixed end-3 z-[90] flex h-6 w-6 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)]"
      style={{ top: 'calc(env(safe-area-inset-top, 0px) + var(--ad-h, 0px) + 10px)' }}
    >
      <span aria-hidden="true" className="h-2 w-2 rounded-full bg-current opacity-50 motion-safe:animate-pulse" />
      <span className="sr-only">{t('common.loading')}</span>
    </div>
  );
}
