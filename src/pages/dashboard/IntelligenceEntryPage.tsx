import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, LockKeyhole, Sparkles } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { PageMeta } from '@/components/ui/PageMeta';
import { loadApprovedIntelligenceReferences, requestIntelligenceAccess, type IntelligenceAccess } from '@/lib/boardlyIntelligence/accessClient';
import './intelligenceEntry.css';

// Public routes load only this small entry. The lab and its model worker are
// not requested until a server-verified account is allowed to use them.
const PrivateLab = lazy(() => import('@/components/intelligence/IntelligenceLab'));
type EntryState = { kind: 'checking' } | { kind: 'denied' } | { kind: 'error'; message: string } | { kind: 'allowed'; access: IntelligenceAccess };

export function IntelligenceEntryNotice({ back, heading = 'Coming Soon', children }: {
  back: string; heading?: string; children?: React.ReactNode;
}) {
  return (
    <main className="bie-canvas">
      <section className="bie-card" aria-labelledby="bie-title">
        <div className="bie-icon" aria-hidden="true"><Sparkles size={26} /></div>
        <div className="bie-kicker">Boardly Intelligence</div>
        <h1 id="bie-title">{heading}</h1>
        <p>{children ?? 'Six specialized AI assistants. A smarter way to learn, create and explore.'}</p>
        <Link className="bie-back" to={back}><ArrowLeft size={16} aria-hidden="true" />Back to Boardly</Link>
      </section>
    </main>
  );
}

function VerifiedLabEntry({ user, back }: { user: { uid: string; getIdToken: () => Promise<string> }; back: string }) {
  const [state, setState] = useState<EntryState>({ kind: 'checking' });
  const [attempt, setAttempt] = useState(0);
  const navigate = useNavigate();
  const loadReferences = useCallback((signal: AbortSignal) => loadApprovedIntelligenceReferences(user, signal), [user]);
  useEffect(() => {
    let active: AbortController | undefined;
    let disposed = false;
    const refresh = () => {
      if (active || disposed) return;
      const request = new AbortController();
      active = request;
      const timeout = window.setTimeout(() => {
        request.abort();
        if (!disposed && active === request) {
          active = undefined;
          setState({ kind: 'error', message: 'The private access check timed out.' });
        }
      }, 12000);
      void requestIntelligenceAccess(user, request.signal)
        .then(access => {
          if (!disposed && !request.signal.aborted) setState({ kind: 'allowed', access });
        })
        .catch(error => {
          if (disposed || active !== request) return;
          if (error?.status === 401 || error?.status === 403) setState({ kind: 'denied' });
          else setState({ kind: 'error', message: error?.name === 'AbortError'
            ? 'The private access check timed out.' : 'The private access check could not be completed.' });
        })
        .finally(() => {
          window.clearTimeout(timeout);
          if (active === request) active = undefined;
        });
    };
    refresh();
    const timer = window.setInterval(refresh, 30000);
    const refreshVisible = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      disposed = true;
      active?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [user, attempt]);

  if (state.kind === 'denied') return <IntelligenceEntryNotice back={back} />;
  if (state.kind === 'checking') return <IntelligenceEntryNotice back={back} heading="Checking private access">Verifying your administrator session.</IntelligenceEntryNotice>;
  if (state.kind === 'error') return <IntelligenceEntryNotice back={back} heading="Private access unavailable">
    {state.message}{' '}
    <button className="bie-inline" type="button" onClick={() => { setState({kind: 'checking'}); setAttempt(x => x + 1); }}>Retry</button>
  </IntelligenceEntryNotice>;
  if (!state.access.config.enabled || state.access.enabledAssistants.length === 0) {
    return <IntelligenceEntryNotice back={back} heading="Private testing is paused">
      <LockKeyhole size={15} aria-hidden="true" className="bie-inline-icon" />{' '}
      <Link className="bie-inline" to="/admin/intelligence">Open Intelligence management</Link> to review the test settings.
    </IntelligenceEntryNotice>;
  }

  if (!state.access.assetAccess) {
    return <IntelligenceEntryNotice back={back} heading="Private workspace unavailable">
      Protected asset delivery is not configured for this deployment. No model was downloaded.
    </IntelligenceEntryNotice>;
  }

  return <Suspense fallback={<IntelligenceEntryNotice back={back} heading="Opening the private lab">No model will download until you choose one.</IntelligenceEntryNotice>}>
    <PrivateLab uid={user.uid} enabledAssistants={state.access.enabledAssistants} loadReferences={loadReferences} onClose={() => navigate(back)} />
  </Suspense>;
}

export function IntelligenceEntryPage() {
  const { user, authStatus, isGuest, isAdmin, isSuperAdmin, isSessionVerified, tokenClaims } = useAuth();
  const [searchParams] = useSearchParams();
  const back = searchParams.get('from') === 'mentors' ? '/dashboard/ai' : user && !isGuest ? '/dashboard' : '/';
  const canRequest = !!user && !isGuest && authStatus === 'authenticated' &&
    tokenClaims.verified && isSessionVerified && (isAdmin || isSuperAdmin);
  return <>
    <PageMeta title="Boardly Intelligence" description="Six specialized AI assistants. A smarter way to learn, create and explore." noindex />
    {canRequest ? <VerifiedLabEntry key={user.uid} user={user} back={back} /> : <IntelligenceEntryNotice back={back} />}
  </>;
}
export default IntelligenceEntryPage;
