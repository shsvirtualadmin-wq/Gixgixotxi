import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * React keeps the old screen visible while a lazy route suspends. The browser
 * history changes before React commits it; surface that gap without capturing
 * clicks, blocking the screen, or changing how the router navigates.
 */
export function RouteOpeningStatus() {
  const location = useLocation();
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
      }, 120);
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
      className="pointer-events-none fixed inset-x-0 z-[90] mx-auto w-fit rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--text)] shadow-sm"
      style={{ top: 'calc(env(safe-area-inset-top, 0px) + var(--ad-h, 0px) + 10px)' }}
    >
      Opening page…
    </div>
  );
}
