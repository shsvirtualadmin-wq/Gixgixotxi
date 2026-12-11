import { MockRegistrationOnDetails } from '@/components/grand-line/MockRegistration';
import React, { useEffect, useState } from 'react';
import { sanitizeUserErrorMessage } from '@/utils/safeErrorMessage';
import { useParams, useNavigate, Link, Navigate, useLocation } from 'react-router-dom';
import {
  Trophy,
  Clock,
  BookOpen,
  User,
  Play,
  Lock,
  Share2,
  Check,
  Award,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Calendar,
} from 'lucide-react';
import { PageMeta } from '@/components/ui/PageMeta';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { BoardlyAvatar } from '@/components/ui/BoardlyAvatar';
import { NotFoundPage } from '@/pages/NotFoundPage';
import {
  computeScorePercentage,
  getAmbassadorTestById,
  getTestLeaderboard,
  getMyTestAttempts,
  type AmbassadorTestDoc,
  type AmbassadorTestAttempt,
  type PublicLeaderboardEntry,
} from '@/services/ambassadorTestService';
import { useAuth } from '@/contexts/AuthContext';
import { useAuthGate } from '@/contexts/AuthGateContext';
import { sanitizeStudentDisplayName, extractIdFromSlug, buildEntitySlug } from '@/utils/privacy';
import { routes } from '@/utils/routes';
import { showApiToast } from '@/lib/api';
import { PdfDownloadButton } from '@/components/drill/PdfDownloadButton';
import { BubbleLoader } from '@/components/ui/BubbleLoader';
import {
  computeGrandLineTestStatus,
  formatPktDateTime,
  getGrandLineCountdownLabel,
} from '@/utils/grandLineSchedule';
import {
  GrandLineStatusPills,
  GrandLineAdminRowControls,
  useServerSyncedClock,
} from '@/components/admin/GrandLineScheduleSheet';

function formatTimeTaken(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export const GrandLineTestInfoPage: React.FC = () => {
  const { idSlug } = useParams<{ idSlug: string }>();
  const { search, hash } = useLocation();
  const params = new URLSearchParams(search);
  if (idSlug && (params.get('mode') === 'result' || params.get('view') === 'result')) {
    const id = extractIdFromSlug(idSlug);
    if (id) return <Navigate to={{ pathname: `/grand-line/test/${encodeURIComponent(id)}/result`, search, hash }} replace />;
  }
  return <GrandLineTestDetails />;
};

function GrandLineTestDetails() {
  const { idSlug, slug, testId: rawTestId } = useParams<{
    idSlug?: string;
    slug?: string;
    testId?: string;
  }>();
  const testId = extractIdFromSlug(idSlug || slug || rawTestId || '');
  const navigate = useNavigate();
  const { user, profile, isAdmin, authStatus, profileLoading } = useAuth();
  const { requireAuth } = useAuthGate();
  const nowMs = useServerSyncedClock(1000);

  const [test, setTest] = useState<AmbassadorTestDoc | null>(null);
  const [leaderboard, setLeaderboard] = useState<PublicLeaderboardEntry[]>([]);
  const [myAttempt, setMyAttempt] = useState<AmbassadorTestAttempt | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let mounted = true;
    if (!testId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    setTest(null);

    Promise.all([
      getAmbassadorTestById(testId, false, { view: 'info', silentErrorToast: true }),
      getTestLeaderboard(testId).catch(() => [] as PublicLeaderboardEntry[]),
      user ? getMyTestAttempts().catch(() => [] as AmbassadorTestAttempt[]) : Promise.resolve([] as AmbassadorTestAttempt[]),
    ])
      .then(([docData, lb, attempts]) => {
        if (!mounted) return;
        setTest(docData);
        setLeaderboard(lb);
        const fromInfo = docData?.myAttempt || null;
        const fromList =
          Array.isArray(attempts) ? attempts.find((a) => a.testId === testId) || null : null;
        setMyAttempt(fromInfo || fromList);
      })
      .catch((err: any) => {
        if (!mounted) return;
        if (err?.status === 404 || err?.code === 'NOT_FOUND') {
          setTest(null);
        } else {
          setLoadError(
            sanitizeUserErrorMessage(
              err,
              'Something went wrong. Please try again.',
              'GrandLineTestInfoPage.load'
            )
          );
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [testId, user, retryCount]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] pt-28 pb-24 px-4">
        <div className="max-w-4xl mx-auto space-y-6">
          <BubbleLoader
            variant="top-bar"
            messages={['Loading drill syllabus & rankings...']}
          />
          <div className="glass-panel p-8 h-64 animate-pulse" />
          <div className="glass-panel p-8 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-14 rounded-xl bg-[var(--surface-raised)] animate-pulse" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] pt-28 pb-24 px-4 flex items-center justify-center">
        <div className="glass-panel p-8 max-w-md w-full text-center">
          <AlertTriangle size={28} className="text-[#D71921] mx-auto mb-3" />
          <h1 className="font-dot text-xl font-bold text-[var(--text)] mb-2">Could not load Boardly Arena drill</h1>
          <p className="text-xs text-[var(--muted)] mb-6">{loadError}</p>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setRetryCount((c) => c + 1)}
              className="btn-primary px-5 py-2.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw size={14} />
              <span>Retry</span>
            </button>
            <Link to="/grand-line" className="btn-secondary px-5 py-2.5 text-xs font-semibold">
              Back to Boardly Arena
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const effectiveStatus = test ? computeGrandLineTestStatus(test, nowMs) : 'draft';
  const countdownLabel = test ? getGrandLineCountdownLabel(test, nowMs) : null;

  const isAuthResolving = authStatus === 'loading' || (Boolean(user) && profileLoading);
  if (test && effectiveStatus === 'draft' && isAuthResolving) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] pt-28 pb-24 px-4">
        <div className="max-w-4xl mx-auto space-y-6">
          <BubbleLoader
            variant="top-bar"
            messages={['Loading drill syllabus & rankings...']}
          />
          <div className="glass-panel p-8 h-64 animate-pulse" />
        </div>
      </div>
    );
  }

  if (!test || (effectiveStatus === 'draft' && !isAdmin && user?.uid !== test.captainUid)) {
    return <NotFoundPage />;
  }

  const canonicalSlug = buildEntitySlug(test.id, test.title);
  const canonicalPath = `/grand-line/test/${canonicalSlug}`;
  const creatorName = sanitizeStudentDisplayName(test.creatorName, test.creatorUid);
  const qCount = test.questionCount || test.questions?.length || 0;
  const estMinutes = Math.max(10, qCount * 1.5);
  const studentFallbackName =
    profile?.displayName?.trim() ||
    user?.displayName?.trim() ||
    (user?.email ? user.email.split('@')[0] : '') ||
    'Student';

  const handleStartTest = () => {
    if (myAttempt) {
      navigate(routes.grandLineTestRun(test.id, 'result'));
      return;
    }
    const currentStatus = computeGrandLineTestStatus(test, nowMs);
    if (currentStatus !== 'live') {
      showApiToast(
        currentStatus === 'scheduled'
          ? 'This test has not started yet.'
          : 'This test has ended and can no longer be started.',
        'error'
      );
      return;
    }
    requireAuth(
      `take the "${test.title}" Boardly Arena test and record your ranking`,
      () => {
        navigate(routes.grandLineTestRun(test.id));
      },
      routes.grandLineTestRun(test.id)
    );
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] pt-28 pb-24 px-4 sm:px-6">
      <PageMeta
        title={`${test.title} — Boardly Arena Public Test by ${creatorName}`}
        description={`View syllabus, question count, duration, and live top scorers for "${test.title}" (${test.subject}) created by Nakama Captain ${creatorName} on Boardly Arena.`}
        canonicalPath={canonicalPath}
      />

      <div className="max-w-4xl mx-auto">
        <Breadcrumbs
          items={[
            { label: 'Boardly Arena', href: '/grand-line' },
            { label: test.title },
          ]}
        />

        <section className="glass-panel p-7 sm:p-10 mb-8 border border-[#D71921]/30">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="section-chip-red">
                <Trophy size={13} />
                <span>Boardly Arena Public Mock Test</span>
              </div>
              <GrandLineStatusPills
                test={test}
                nowMs={nowMs}
                showWindow={true}
                showCountdown={true}
              />
              {myAttempt && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-[var(--success-bg)] text-[var(--success)] border border-[var(--success-border)]">
                  <CheckCircle2 size={13} />
                  <span>
                    {`Attempted · ${myAttempt.score}/${myAttempt.totalQuestions} (${computeScorePercentage(myAttempt.score, myAttempt.totalQuestions, myAttempt.percentage)}%)`}
                  </span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {isAdmin && (
                <GrandLineAdminRowControls
                  test={test}
                  nowMs={nowMs}
                  compact={true}
                  onUpdated={(updated) =>
                    setTest((prev) => (prev ? { ...prev, ...updated } : updated))
                  }
                />
              )}
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(`${window.location.origin}${canonicalPath}`);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className="glass-pill px-3 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copied ? <Check size={13} className="text-[var(--success)]" /> : <Share2 size={13} />}
                <span>{copied ? 'Link Copied' : 'Share Test'}</span>
              </button>
            </div>
          </div>

          <h1 className="font-dot text-2xl sm:text-4xl font-bold text-[var(--text)] mb-3">
            {test.title}
          </h1>

          <p className="text-sm text-[var(--muted)] mb-6">
            Published by Nakama Captain{' '}
            <Link
              to={`/captains/${encodeURIComponent(test.creatorUid)}`}
              className="text-[var(--text)] font-semibold hover:text-[#D71921] underline underline-offset-2"
            >
              {creatorName}
            </Link>{' '}
            for {test.subject} entrance &amp; board preparation.
          </p>

          {/* Info Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-8">
            <div className="glass-card p-4">
              <div className="flex items-center gap-1.5 text-xs text-[var(--muted)] mb-1">
                <BookOpen size={13} className="text-[#D71921]" />
                <span>Subject / Syllabus</span>
              </div>
              <p className="text-sm font-bold text-[var(--text)]">{test.subject || 'Multi-Subject'}</p>
            </div>

            <div className="glass-card p-4">
              <div className="flex items-center gap-1.5 text-xs text-[var(--muted)] mb-1">
                <Award size={13} className="text-[#D71921]" />
                <span>Questions</span>
              </div>
              <p className="text-sm font-bold text-[var(--text)]">{qCount} MCQs</p>
            </div>

            <div className="glass-card p-4">
              <div className="flex items-center gap-1.5 text-xs text-[var(--muted)] mb-1">
                <Clock size={13} className="text-[#D71921]" />
                <span>Est. Duration</span>
              </div>
              <p className="text-sm font-bold text-[var(--text)]">{Math.round(estMinutes)} Mins</p>
            </div>

            <div className="glass-card p-4">
              <div className="flex items-center gap-1.5 text-xs text-[var(--muted)] mb-1">
                <User size={13} className="text-[#D71921]" />
                <span>Captain Author</span>
              </div>
              <p className="text-sm font-bold text-[var(--text)] truncate">{creatorName}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {myAttempt ? (
              <>
                <button
                  type="button"
                  onClick={() => navigate(routes.grandLineTestRun(test.id, 'result'))}
                  className="btn-primary px-6 py-3 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <CheckCircle2 size={15} />
                  <span>View Result</span>
                </button>
                <PdfDownloadButton
                  label={isAdmin ? 'Download Report' : 'Download PDF'}
                  variant="secondary"
                  className="px-5 py-3 text-xs sm:text-sm font-semibold"
                  onDownload={async (onProgress, signal) => {
                    const { downloadDrillResultPdfByTestId } = await import(
                      '@/utils/testPdfExporter'
                    );
                    await downloadDrillResultPdfByTestId(
                      test.id,
                      myAttempt,
                      studentFallbackName,
                      onProgress,
                      signal,
                      false
                    );
                    showApiToast('Result PDF downloaded successfully!', 'success');
                  }}
                />
                {isAdmin && (
                  <PdfDownloadButton
                    label="Download Answer Key"
                    variant="outline"
                    className="px-5 py-3 text-xs sm:text-sm font-semibold border-[var(--success-border)] text-[var(--success)] hover:bg-[var(--success-bg)]"
                    onDownload={async (onProgress, signal) => {
                      const { downloadDrillResultPdfByTestId } = await import(
                        '@/utils/testPdfExporter'
                      );
                      await downloadDrillResultPdfByTestId(
                        test.id,
                        myAttempt,
                        studentFallbackName,
                        onProgress,
                        signal,
                        true
                      );
                      showApiToast('Answer Key PDF downloaded successfully!', 'success');
                    }}
                  />
                )}
              </>
            ) : (
              <>
                {effectiveStatus === 'live' && (
                  <button
                    type="button"
                    onClick={handleStartTest}
                    className="btn-primary px-6 py-3 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    {user ? <Play size={15} /> : <Lock size={15} />}
                    <span>{user ? 'Start Timed Test Now' : 'Sign in to Take Test'}</span>
                  </button>
                )}

                {effectiveStatus === 'scheduled' && <MockRegistrationOnDetails testId={test.id} />}
                {effectiveStatus === 'scheduled' && (
                  <div className="w-full sm:w-auto px-5 py-3.5 rounded-2xl bg-[var(--warning-bg)] border border-[var(--warning-border)] text-[var(--warning)] flex items-center gap-3">
                    <Calendar size={18} className="text-[var(--warning)] shrink-0" />
                    <div className="text-xs sm:text-sm">
                      <span className="font-bold block">
                        Starts on {formatPktDateTime(test.startAt) || 'scheduled time'}
                      </span>
                      {countdownLabel && (
                        <span className="text-xs text-[var(--warning)] tabular-nums">
                          {countdownLabel}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {effectiveStatus === 'ended' && (
                  <div className="w-full sm:w-auto px-5 py-3.5 rounded-2xl bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text)] flex items-center gap-3">
                    <Clock size={18} className="text-[var(--text-muted)] shrink-0" />
                    <div className="text-xs sm:text-sm">
                      <span className="font-bold block">
                        This test has ended
                        {test.endAt ? ` (${formatPktDateTime(test.endAt)})` : ''}
                      </span>
                      <span className="text-xs text-[var(--muted)]">
                        New attempts are closed. Standings and leaderboard remain visible below.
                      </span>
                    </div>
                  </div>
                )}

                {isAdmin && (
                  <PdfDownloadButton
                    label="Download Answer Key"
                    variant="secondary"
                    className="px-5 py-3 text-xs sm:text-sm font-semibold border-[var(--success-border)] text-[var(--success)] hover:bg-[var(--success-bg)]"
                    onDownload={async (onProgress, signal) => {
                      const { downloadDrillResultPdfByTestId } = await import(
                        '@/utils/testPdfExporter'
                      );
                      await downloadDrillResultPdfByTestId(
                        test.id,
                        undefined,
                        studentFallbackName,
                        onProgress,
                        signal,
                        true
                      );
                      showApiToast('Admin Answer Key PDF downloaded!', 'success');
                    }}
                  />
                )}
              </>
            )}

            <Link
              to="/grand-line/leaderboard"
              className="btn-secondary px-5 py-3 text-xs sm:text-sm font-semibold"
            >
              Global Standings
            </Link>
          </div>
          {myAttempt && (
            <p className="text-xs text-[var(--muted)] mt-3">
              Each Boardly Arena test can only be attempted once.
            </p>
          )}
        </section>

        {/* Top Scorers Panel */}
        <section className="glass-panel p-5 sm:p-8 overflow-hidden">
          <div className="flex items-center justify-between gap-2 mb-5">
            <div className="min-w-0">
              <h2 className="font-dot text-lg sm:text-xl font-bold text-[var(--text)] truncate">
                Top Scorers on This Test
              </h2>
              <p className="text-xs text-[var(--muted)]">
                Real-time rankings from verified Boardly Arena test attempts.
              </p>
            </div>
            <span className="glass-pill px-3 py-1 text-xs text-[var(--muted)] shrink-0">
              {`${leaderboard.length} ${leaderboard.length === 1 ? 'Attempt' : 'Attempts'}`}
            </span>
          </div>

          {leaderboard.length === 0 ? (
            <div className="glass-card p-8 text-center">
              <Trophy size={24} className="text-[var(--muted)] mx-auto mb-2" />
              <p className="text-sm font-semibold text-[var(--text)] mb-1">
                No attempts yet. Be the first.
              </p>
              <p className="text-xs text-[var(--muted)]">
                Sign in and complete this test to claim the #1 spot on the leaderboard.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {leaderboard.slice(0, 25).map((entry) => {
                const displayName =
                  (entry.userName || entry.studentName || entry.name || '').trim() || 'Student';
                const isCurrentUser =
                  Boolean(user?.uid && entry.studentUid && entry.studentUid === user.uid);
                const displayPercentage = computeScorePercentage(
                  entry.score,
                  entry.totalQuestions,
                  entry.percentage
                );
                return (
                  <div
                    key={`${entry.rank}-${entry.id || displayName}`}
                    className={`glass-row flex items-center justify-between gap-2 sm:gap-3 p-3 sm:p-3.5 rounded-xl border ${
                      isCurrentUser
                        ? 'border-[#D71921]/60 bg-[#D71921]/10'
                        : 'border-[var(--border)]'
                    }`}
                  >
                    <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                      <span
                        className={`font-dot text-xs sm:text-sm font-bold w-6 sm:w-7 shrink-0 tabular-nums ${
                          entry.rank === 1
                            ? 'text-[var(--warning)]'
                            : entry.rank === 2
                            ? 'text-[var(--text-secondary)]'
                            : entry.rank === 3
                            ? 'text-amber-700 dark:text-amber-500'
                            : 'text-[#D71921]'
                        }`}
                      >
                        #{entry.rank}
                      </span>
                      <BoardlyAvatar
                        uid={entry.studentUid || `${entry.rank}-${displayName}`}
                        name={displayName}
                        equippedAvatar={entry.userAvatar || null}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-[var(--text)] truncate">
                            {displayName}
                          </p>
                          {isCurrentUser && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#D71921] text-white shrink-0">
                              You
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[var(--muted)] truncate">
                          {`${formatTimeTaken(entry.timeTakenSeconds)} · ${displayPercentage}% accuracy`}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <span className="text-xs sm:text-sm font-bold text-[var(--text)] block">
                        {`${entry.score}/${entry.totalQuestions}`}
                      </span>
                      <span className="block text-[10px] font-semibold text-[#D71921]">
                        {`${displayPercentage}%`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default GrandLineTestInfoPage;
