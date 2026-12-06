import { useState, useEffect } from 'react';
import { useLocation, useNavigate, Link, Navigate } from 'react-router-dom';
import { useUserProfile } from '@/hooks/useUserProfile';
import { useAuth } from '@/contexts/AuthContext';
import { OnboardingShell } from '@/components/onboarding/OnboardingShell';
import { StepSubjects } from '@/components/onboarding/StepSubjects';
import { StepSummary } from '@/components/onboarding/StepSummary';
import { LineLoader } from '@/components/ui/LineLoader';
import { logRedirect } from '@/utils/debugTracker';
import {
  clearPostLoginRedirect,
  persistPostLoginRedirect,
  readPostLoginRedirect,
  sanitizeRedirectTarget,
} from '@/utils/routeGuards';
import { ArrowLeft, AlertCircle, RefreshCw } from 'lucide-react';

export function OnboardingPage() {
  const { user, profile, loading: profileLoading, error: profileError, retryFetch } = useUserProfile();
  const { isSessionVerified, otpVerificationState, authStatus } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [step, setStep] = useState(1);
  const [subjects, setSubjects] = useState<string[]>([]);
  const [hasPrefilled, setHasPrefilled] = useState(false);
  const [timeoutExceeded, setTimeoutExceeded] = useState(false);

  const searchParams = new URLSearchParams(location.search);
  const redirectParam = sanitizeRedirectTarget(
    searchParams.get('redirect') || searchParams.get('returnTo')
  );

  useEffect(() => {
    if (redirectParam) {
      persistPostLoginRedirect(redirectParam);
    }
  }, [redirectParam]);

  // Pre-fill subjects from profile when available
  useEffect(() => {
    if (profile && !hasPrefilled) {
      if (Array.isArray(profile.subjects) && profile.subjects.length > 0) {
        setSubjects(profile.subjects);
      }
      setHasPrefilled(true);
    }
  }, [profile, hasPrefilled]);

  // 8-second safety timeout
  useEffect(() => {
    if (!profileLoading) return;
    const timer = setTimeout(() => {
      setTimeoutExceeded(true);
    }, 8000);
    return () => clearTimeout(timer);
  }, [profileLoading]);

  // Unauthenticated redirect to login (wait for authStatus to settle so reloads don't bounce)
  useEffect(() => {
    if (authStatus === 'loading' || profileLoading) return;
    if (!user) {
      const target = redirectParam || readPostLoginRedirect();
      const loginUrl = target ? `/login?redirect=${encodeURIComponent(target)}` : '/login';
      logRedirect('/onboarding', loginUrl, 'OnboardingPage (unauthenticated user)');
      navigate(loginUrl, { replace: true });
    }
  }, [authStatus, user, profileLoading, navigate, redirectParam]);

  if (
    authStatus === 'loading' ||
    (user && (otpVerificationState.status === 'idle' || otpVerificationState.status === 'checking'))
  ) {
    return <LineLoader context="onboarding" variant="page" />;
  }

  if (user && !isSessionVerified) {
    const target = redirectParam || readPostLoginRedirect();
    const verifyUrl = target
      ? `/verify-email?redirect=${encodeURIComponent(target)}`
      : '/verify-email';
    return <Navigate to={verifyUrl} replace />;
  }

  const handleComplete = () => {
    const target = redirectParam || readPostLoginRedirect();
    clearPostLoginRedirect();
    if (target) {
      logRedirect('/onboarding', target, 'OnboardingPage (Save successful -> return to target)');
      navigate(target, { replace: true });
      return;
    }
    logRedirect('/onboarding', '/dashboard', 'OnboardingPage (Save successful)');
    navigate('/dashboard', { replace: true });
  };

  return (
    <div className="w-full flex flex-col items-center">
      {/* Return to Cockpit shortcut */}
      <div className="w-full max-w-lg pt-4 px-4 flex justify-between items-center text-xs text-[var(--muted)] font-heading">
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-1.5 hover:text-[var(--text)] transition-colors"
        >
          <ArrowLeft size={14} />
          <span>Return to Cockpit</span>
        </Link>
        <span className="text-[11px] text-[var(--muted)]">Profile Setup</span>
      </div>

      {/* Timeout notice if profile fetch is slow or failed */}
      {(timeoutExceeded || profileError) && !profile && (
        <div className="w-full max-w-lg mt-3 px-4">
          <div className="p-3 rounded-xl bg-[var(--warning-bg)] border border-[var(--warning-border)] text-[var(--warning)] text-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle size={15} className="text-[var(--warning)] shrink-0" />
              <span>Could not load your saved profile. You can proceed to set your subjects below.</span>
            </div>
            <button
              type="button"
              onClick={retryFetch}
              className="text-[11px] px-2.5 py-1 rounded bg-[var(--warning)] hover:opacity-90 text-[var(--bg)] font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <RefreshCw size={11} />
              Retry
            </button>
          </div>
        </div>
      )}

      <OnboardingShell step={step}>
        {step === 1 && (
          <StepSubjects
            subjects={subjects}
            weakChapters={[]}
            onSubjectsChange={setSubjects}
            onNext={() => setStep(2)}
            onBack={() => navigate('/dashboard', { replace: true })}
          />
        )}
        {step === 2 && (
          <StepSummary
            data={{ subjects }}
            onBack={() => setStep(1)}
            onComplete={handleComplete}
          />
        )}
      </OnboardingShell>
    </div>
  );
}

export default OnboardingPage;
