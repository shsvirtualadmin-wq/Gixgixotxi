import '@/components/auth/authBrand.css';
import { Link } from 'react-router-dom';
import { PageMeta } from '@/components/ui/PageMeta';
import { Logo } from '@/components/ui/Logo';
import { BoardlyLoader } from '@/components/ui/BoardlyLoader';
import { Home, ArrowLeft } from 'lucide-react';
import { useHomeUrl, useSmartBack } from '@/utils/homeUrl';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';

export function NotFoundPage() {
  const authCtx = useAuth();
  const authStatus = authCtx?.authStatus ?? 'loading';
  const user = authCtx?.user ?? null;
  const profileLoading = Boolean(authCtx?.profileLoading);
  const homeUrl = useHomeUrl();
  const handleBack = useSmartBack();
  const { t, isRtl } = useLanguage();

  // Never flash a 404 screen while Firebase Auth or user profile/role checks are still resolving.
  if (authStatus === 'loading' || (Boolean(user) && profileLoading)) {
    return <BoardlyLoader variant="page" />;
  }

  return (
    <>
      <PageMeta
        title={`404 — ${t('notFound.title')}`}
        description={t('notFound.metaDescription')}
        noindex={true}
      />
      <div className="w-full flex-1 min-h-[calc(100dvh-160px)] flex items-center justify-center px-4 sm:px-6 py-12 page-enter">
        <div className="boardly-auth-card w-full max-w-lg mx-auto text-center p-5 sm:p-12 space-y-6">
          <div className="flex justify-center pb-1">
            <Link to={homeUrl} aria-label="Boardly">
              <Logo height={32} className="text-[var(--text)] hover:opacity-80 transition-opacity" />
            </Link>
          </div>
          <div className="flex justify-center">
            <span className="section-chip-red">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
              {t('notFound.error404')}
            </span>
          </div>

          <div>
            <h1
              className="text-6xl sm:text-7xl font-black text-[var(--accent-text)] font-heading tracking-tight ltr-nums"
              style={{ fontFamily: 'var(--font-heading)' }}
            >
              404
            </h1>
            <h2
              className="text-2xl sm:text-3xl font-black text-[var(--text)] mt-3 font-heading tracking-tight"
              style={{ fontFamily: 'var(--font-heading)' }}
            >
              {t('notFound.title')}
            </h2>
            <p className="text-sm text-[var(--muted)] mt-2 leading-relaxed">
              {t('notFound.description')}
            </p>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              to={homeUrl}
              className="btn-primary w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-bold active:scale-[0.98]"
            >
              <Home size={18} />
              <span>{t('notFound.backToHome')}</span>
            </Link>
            <button
              onClick={handleBack}
              className="btn-secondary w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-semibold active:scale-[0.98]"
            >
              <ArrowLeft size={18} className="rtl-mirror" />
              <span>{t('common.goBack')}</span>
            </button>
          </div>
          <Link to="/contact" className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--accent-text)] underline underline-offset-4">
            {isRtl ? 'خراب لنک کی اطلاع دیں' : 'Report a broken link'}
          </Link>
        </div>
      </div>
    </>
  );
}

export default NotFoundPage;
