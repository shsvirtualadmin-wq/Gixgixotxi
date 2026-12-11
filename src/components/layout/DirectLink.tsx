import { Link, Navigate, Outlet, useLocation, useParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { LineLoader } from '@/components/ui/LineLoader';
import { PageMeta } from '@/components/ui/PageMeta';
import { buildFullPath, buildLoginRedirectUrl, evaluateDashboardRouteAccess, sanitizeRedirectTarget } from '@/utils/routeGuards';
import { isUserAuthenticated } from '@/utils/homeUrl';

/** Canonicalize a known alias without losing specification, filter or comment state. */
export function DirectLink({ to, includeId = false }: { to: string; includeId?: boolean }) {
  const { search, hash } = useLocation();
  const { id } = useParams();
  if (includeId && !id) return null;
  const destination = includeId ? to + '/' + encodeURIComponent(id!) : to;
  return <Navigate to={{ pathname: destination, search, hash }} replace />;
}

/** Private attempts have no public equivalent. Wait for sign-in before mounting their readers. */
export function PrivateAttemptEntry() {
  const { user, authStatus, profileLoading, isGuest, isSessionVerified, isSigningOut, otpVerificationState } = useAuth();
  const { pathname, search, hash } = useLocation();
  const decision = evaluateDashboardRouteAccess({
    authStatus,
    profileLoading,
    isAuthenticated: isUserAuthenticated(user, profileLoading, authStatus),
    hasUser: Boolean(user),
    isGuest,
    isSessionVerified,
    isSigningOut,
    otpStatus: otpVerificationState.status,
    otpPurpose: otpVerificationState.purpose,
  });
  const target = sanitizeRedirectTarget(buildFullPath(pathname, search, hash));
  if (decision.action === 'redirect_login_clean') return <Navigate to="/login" replace />;
  if (decision.action === 'redirect_verify_email' && target) return <Navigate to={`/verify-email?redirect=${encodeURIComponent(target)}`} replace />;
  if (decision.action === 'redirect_login') return <Navigate to={buildLoginRedirectUrl(pathname, search, hash)} replace />;
  if (decision.action !== 'allow' || !user) return <LineLoader context="results" variant="page" />;
  return <Outlet />;
}

/** Leave the requested address visible without rendering protected content. */
export function DirectLinkAccessDenied({ area }: { area: string }) {
  return <main className="mx-auto max-w-lg px-5 py-20 text-center">
    <PageMeta title="Access required | Boardly" description="This Boardly page requires a different account role." noindex />
    <h1 className="text-2xl font-bold">Access required</h1>
    <p className="mt-3 text-[var(--muted)]">Your current account doesn’t have access to {area}.</p>
    <Link className="btn-primary mt-6 inline-flex px-5 py-3" to="/dashboard">Go to dashboard</Link>
  </main>;
}
