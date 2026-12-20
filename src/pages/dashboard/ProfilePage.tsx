import '@/styles/studentProgress.css';
import React from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { RefreshCw, AlertCircle } from 'lucide-react';
import { ProfileView } from '@/components/profile/ProfileView';
import { PageMeta } from '@/components/ui/PageMeta';
import { t as translate } from '@/i18n';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { BoardlyLoader } from '@/components/ui/BoardlyLoader';
import { resolvePrivateProfileState } from '@/utils/profileSessionState';
import { buildLoginRedirectUrl } from '@/utils/routeGuards';

interface ProfileErrorBoundaryProps {
  children: React.ReactNode;
}

interface ProfileErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class ProfileErrorBoundary extends React.Component<
  ProfileErrorBoundaryProps,
  ProfileErrorBoundaryState
> {
  constructor(props: ProfileErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ProfileErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('[ProfilePage ErrorBoundary caught]:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[100dvh] bg-[var(--bg)] text-[var(--text)] flex items-center justify-center p-4">
          <div className="w-full max-w-md p-6 rounded-[28px] bg-[var(--card)] border border-[var(--border)] shadow-[var(--settings-card-shadow)] text-center flex flex-col items-center gap-4">
            <div className="w-12 h-12 rounded-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text-muted)] flex items-center justify-center">
              <AlertCircle size={22} />
            </div>
            <div className="flex flex-col gap-1">
              <h3 className="text-[16px] font-semibold text-[var(--text)]">
                {translate('profile.errorTitle')}
              </h3>
              <p className="text-[13px] text-[var(--text-muted)] leading-relaxed">
                {this.state.error?.message || translate('profile.errorDesc')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, error: null });
              }}
              className="min-h-[44px] px-5 rounded-full bg-[var(--accent)] text-white text-[14px] font-semibold inline-flex items-center gap-2 hover:opacity-95 transition-opacity cursor-pointer"
            >
              <RefreshCw size={15} />
              <span>{translate('common.retry')}</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function ProfilePage({ editInitially = false }: { editInitially?: boolean }) {
  const [searchParams] = useSearchParams();
  const targetUid = editInitially ? null : searchParams.get('uid');
  const { t } = useLanguage();
  const { user, authStatus, profileLoading } = useAuth();
  const { pathname, search, hash } = useLocation();
  const session = resolvePrivateProfileState(authStatus, user?.uid, profileLoading);
  const viewUid = session.kind === 'ready' ? targetUid || session.uid : null;

  return (
    <>
      <PageMeta
        title={`${t('profile.title')} | Boardly`}
        description={t('profile.metaDesc')}
      />
      {session.kind === 'restoring' ? (
        <section role="status" aria-live="polite" className="mx-auto w-full max-w-xl p-6 text-center">
          <p className="text-sm text-[var(--text-muted)]">Restoring your session…</p>
          <BoardlyLoader variant="section" />
        </section>
      ) : session.kind === 'ready' && viewUid ? (
        <ProfileErrorBoundary key={JSON.stringify([session.uid, viewUid])}>
          <ProfileView targetUid={viewUid} isFullPage={true} editInitially={editInitially} />
        </ProfileErrorBoundary>
      ) : (
        <section className="mx-auto w-full max-w-xl space-y-3 p-6 text-center">
          <h1 className="font-heading text-lg font-bold text-[var(--text)]">Sign in to see your profile</h1>
          <p className="text-sm text-[var(--text-muted)]">Boardly couldn’t confirm your session.</p>
          <Link to={buildLoginRedirectUrl(pathname, search, hash)} className="btn-primary inline-flex min-h-11 items-center px-5">
            Sign in
          </Link>
        </section>
      )}
    </>
  );
}

export default ProfilePage;
