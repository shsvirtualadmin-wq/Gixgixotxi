import { Suspense, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, Compass, Flame, LayoutDashboard } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { getParentRoute } from '@/utils/navigationParentMap';

type Props = {
  children: ReactNode;
  pathname: string;
  isGuest: boolean;
};

export function DashboardRouteBoundary({ children, pathname, isGuest }: Props) {
  const { t } = useLanguage();
  const path = pathname.replace(/\/$/, '');
  const settingsHome = path === '/settings' || path === '/dashboard/settings';
  const settings = settingsHome || /^\/(?:dashboard\/)?settings\//.test(path);
  const title = settings ? t('settings.title')
    : /^\/(?:dashboard\/)?commons(?:\/|$)/.test(path) || path === '/saved' ? t('nav.commons')
    : /^\/dashboard\/streaks?$/.test(path) ? t('nav.streak')
    : null;
  const loading = settings ? (
    <section data-boardly-motion-static data-dashboard-route-loading className="mx-auto min-h-48 w-full max-w-[640px] px-4 py-4">
      <div className="mb-5 flex items-center gap-3">
        <Link to={getParentRoute(pathname)} replace aria-label={t('nav.goBack')}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]">
          <ChevronLeft aria-hidden="true" size={20} />
        </Link>
        <h1 className="text-lg font-bold text-[var(--text)]">{title}</h1>
      </div>
      {settingsHome && (
        <nav aria-label={t('settings.title')} className="grid gap-2">
          {[
            { to: isGuest ? '/grand-line' : '/dashboard/arena?tab=mock-exams', label: t('nav.grandLine'), Icon: Compass },
            { to: '/dashboard', label: t('nav.dashboard'), Icon: LayoutDashboard },
            { to: '/dashboard/streaks', label: t('nav.streak'), Icon: Flame },
          ].map(({ to, label, Icon }) => (
            <Link key={to} to={to} className="flex min-h-[48px] items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 font-semibold text-[var(--text)]">
              <Icon size={18} className="text-[var(--accent)]" aria-hidden="true" />{label}
            </Link>
          ))}
        </nav>
      )}
      <p role="status" className="mt-4 text-sm text-[var(--text-muted)]">{t('common.loading')}</p>
    </section>
  ) : (
    <section data-boardly-motion-static data-dashboard-route-loading
      className="mx-auto grid min-h-28 w-full max-w-[1400px] content-center gap-1 px-5 py-4 text-sm text-[var(--text-muted)]">
      {title && <h1 className="text-base font-semibold text-[var(--text)]">{title}</h1>}
      <p role="status">{t('common.loading')}</p>
    </section>
  );
  // A fresh boundary allows the destination shell to commit immediately, even
  // when React Router is transitioning away from a previously revealed route.
  return <Suspense key={pathname} fallback={loading}>{children}</Suspense>;
}
