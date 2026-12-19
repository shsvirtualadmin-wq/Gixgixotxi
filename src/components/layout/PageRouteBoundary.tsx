import { Suspense, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useLanguage } from '@/contexts/LanguageContext';

const sectionTitleKeys = [
  [/^\/commons(?:\/|$)/, 'nav.commons'],
  [/^\/(?:formula-vault|formulas)(?:\/|$)/, 'nav.formulas'],
  [/^\/(?:grand-line|arena|tests)(?:\/|$)/, 'nav.grandLine'],
  [/^\/aggregate-calculator(?:\/|$)/, 'nav.aggregate'],
  [/^\/rewards(?:\/|$)/, 'nav.rewards'],
  [/^\/pricing(?:\/|$)/, 'plans.chooseAPlan'],
  [/^\/login\/?$/, 'auth.signIn'],
  [/^\/signup\/?$/, 'auth.createAccount'],
  [/^\/forgot-password\/?$/, 'auth.resetPasswordTitle'],
] as const;

/** Keep the page shell mounted and acknowledge the selected route even if
 * its module hasn't arrived; navigation and back remain available. */
export function PageRouteBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { t } = useLanguage();
  const titleKey = sectionTitleKeys.find(([match]) => match.test(pathname))?.[1];

  return (
    <Suspense key={pathname} fallback={
      <section data-boardly-motion-static data-page-route-loading
        className="mx-auto grid min-h-28 w-full max-w-[1400px] content-center gap-1 px-5 py-4 text-sm text-[var(--text-muted)]">
        {titleKey && <h1 className="text-base font-semibold text-[var(--text)]">{t(titleKey)}</h1>}
        <p role="status">{t('common.loading')}</p>
      </section>
    }>
      {children}
    </Suspense>
  );
}
