import { DirectLinkAccessDenied } from '@/components/layout/DirectLink';
import { type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { RoutePageSkeleton } from '@/components/ui/Skeleton';
import {
  buildFullPath,
  buildLoginRedirectUrl,
  evaluateRoleGuardAccess,
  persistPostLoginRedirect,
} from '@/utils/routeGuards';

interface RoleGuardProps {
  requiredRole: 'examiner' | 'captain';
  children: ReactNode;
}

export function RoleGuard({ requiredRole, children }: RoleGuardProps) {
  const {
    user,
    authStatus,
    profileLoading,
    isExaminer,
    isAdmin,
    isSuperAdmin,
    tokenClaims,
    isGuest,
    otpVerificationState,
    isSessionVerified,
  } = useAuth();
  const location = useLocation();

  // Examiners and Admins can access Examiner Studio (Examiners manage own tests; Admins manage all tests).
  // Students never see Examiner tools.
  const hasSuperAdmin = isSuperAdmin || tokenClaims?.superAdmin === true;
  const hasAdmin = hasSuperAdmin || isAdmin || tokenClaims?.admin === true;
  const hasExaminerOrAdmin = hasAdmin || isExaminer;

  const decision = evaluateRoleGuardAccess({
    requiredRole: requiredRole === 'examiner' ? 'examiner' : 'captain',
    authStatus,
    profileLoading,
    hasUser: Boolean(user),
    isGuest,
    tokenClaimsVerified: Boolean(tokenClaims?.verified),
    hasCaptainOrAbove: hasExaminerOrAdmin,
    otpStatus: otpVerificationState.status,
    otpPurpose: otpVerificationState.purpose,
    isSessionVerified,
  });

  if (decision.action === 'loading') {
    return <RoutePageSkeleton pathname={location.pathname} />;
  }

  if (decision.action === 'redirect_login' || decision.action === 'redirect_verify_email') {
    const target = buildFullPath(location.pathname, location.search, location.hash);
    persistPostLoginRedirect(target);
    const dest =
      decision.action === 'redirect_verify_email'
        ? `/verify-email?redirect=${encodeURIComponent(target)}`
        : buildLoginRedirectUrl(location.pathname, location.search, location.hash);
    return <Navigate to={dest} replace />;
  }

  if (decision.action === 'allow') {
    return <>{children}</>;
  }

  // Students without Examiner or Admin role never see Examiner tools
  return <DirectLinkAccessDenied area="Examiner Studio" />;
}
