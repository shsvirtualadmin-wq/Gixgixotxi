import { useState, useEffect, useCallback, useRef } from 'react';
import { sanitizeUserErrorMessage } from '@/utils/safeErrorMessage';
import { useParams, useNavigate, useSearchParams, useLocation, Link } from 'react-router-dom';
import {
  Clock,
  ChevronRight,
  CheckCircle2,
  XCircle,
  Trophy,
  Compass,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  FileCheck2,
  Eye,
  RefreshCw,
  Calendar,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import {
  getAmbassadorTestById,
  getAllPublicGrandLineTests,
  getMyTestAttemptForTest,
  submitAmbassadorTestAttempt,
  getArenaQuestionProgress,
  saveArenaQuestionAnswer,
  advanceArenaQuestion,
  type AmbassadorCustomTest,
  type AmbassadorTestDoc,
  type AmbassadorTestAttempt,
  type GradedAttemptQuestion,
} from '@/services/ambassadorTestService';
import { MathText } from '@/components/ui/MathText';
import { repairSplitOrGarbledMcqOptions } from '@/lib/math';
import { resolveCosmeticItemId } from '@/components/ui/BoardlyAvatar';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { extractIdFromSlug } from '@/utils/privacy';
import { routes } from '@/utils/routes';
import { showApiToast } from '@/lib/api';
import { PdfDownloadButton } from '@/components/drill/PdfDownloadButton';
import { BubbleLoader } from '@/components/ui/BubbleLoader';
import {
  notifyTestStarted,
  notifyTestCompleted,
  computeSubjectBreakdownFromQuestions,
} from '@/services/emailNotificationService';
import {
  formatPktDateTime,
  formatLiveCountdown,
  recordServerTimeOffset,
  getServerNowMs,
} from '@/utils/grandLineSchedule';
import { useServerSyncedClock } from '@/components/admin/GrandLineScheduleSheet';
import { useBodyScrollLock } from '@/utils/scrollLock';
import { recordCompletedPracticeForStreak } from '@/services/streakEngine';
import { trackStreakBatch } from '@/services/boardlyStreakService';

const DEFAULT_ALREADY_ATTEMPTED_MSG =
  'Each Boardly Arena test can only be attempted once.';

export function GrandLineTestRunnerPage() {
  const { testId: rawTestId } = useParams<{ testId: string }>();
  const testId = extractIdFromSlug(rawTestId || '');
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const isResultMode =
    searchParams.get('mode') === 'result' ||
    searchParams.get('view') === 'result' ||
    location.pathname.endsWith('/result');
  const navigate = useNavigate();
  const { user, profile, isAdmin, profileLoading: authLoading } = useAuth();

  const [test, setTest] = useState<AmbassadorCustomTest | null>(null);
  const [otherTests, setOtherTests] = useState<AmbassadorTestDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [retryCount, setRetryCount] = useState(0);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [alreadyAttemptedInfo, setAlreadyAttemptedInfo] = useState<{
    message: string;
    attemptId?: string;
    attempt?: Partial<AmbassadorTestAttempt>;
  } | null>(null);
  const [notLiveInfo, setNotLiveInfo] = useState<{
    effectiveStatus: 'scheduled' | 'ended' | 'draft';
    startAt?: number | null;
    endAt?: number | null;
    message: string;
  } | null>(null);
  const [loadingMyResult, setLoadingMyResult] = useState(false);
  const nowMs = useServerSyncedClock(1000);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [submitted, setSubmitted] = useState(false);
  const [scoreResult, setScoreResult] = useState<{
    attemptId?: string;
    testTitle: string;
    subject: string;
    captainName: string;
    crewName: string;
    studentName: string;
    date?: string;
    score: number;
    totalQuestions: number;
    percentage: number;
    timeTakenSeconds: number;
    gradedQuestions: GradedAttemptQuestion[];
  } | null>(null);
  const [timeLeftSec, setTimeLeftSec] = useState(0);
  const startTimeRef = useRef<number>(Date.now());
  const deadlineRef = useRef<number | null>(null);
  const [questionTimeLeftSec, setQuestionTimeLeftSec] = useState(0);
  const [questionDeadlineAt, setQuestionDeadlineAt] = useState<number | null>(null);
  const [savingAnswer, setSavingAnswer] = useState(false);
  const questionDeadlineRef = useRef<number | null>(null);
  const syncingProgressRef = useRef(false);
  const progressRetryAfterRef = useRef(0);
  const loadedIdentityRef = useRef('');
  const attemptIdentity = `${testId}:${user?.uid || ''}:${isResultMode ? 'result' : 'attempt'}`;
  const authReady = !authLoading || loadedIdentityRef.current === attemptIdentity;

  const isActivelyRunning = Boolean(
    !loading &&
      !notFound &&
      !notLiveInfo &&
      !alreadyAttemptedInfo &&
      !submitted &&
      !loadError &&
      test &&
      test.questions.length > 0
  );

  useBodyScrollLock(isActivelyRunning, 'grand-line-test-runner');

  useEffect(() => {
    if (typeof document === 'undefined' || !document.body) return;
    if (isActivelyRunning) {
      document.body.setAttribute('data-fullscreen-modal-open', 'true');
      window.dispatchEvent(new Event('boardly:modal-change'));
      return () => {
        document.body.removeAttribute('data-fullscreen-modal-open');
        window.dispatchEvent(new Event('boardly:modal-change'));
      };
    } else {
      document.body.removeAttribute('data-fullscreen-modal-open');
      window.dispatchEvent(new Event('boardly:modal-change'));
    }
  }, [isActivelyRunning]);

  const resolveStudentProfileName = useCallback((): string => {
    const fromProfile = String(profile?.displayName || '').trim();
    if (fromProfile && fromProfile.toLowerCase() !== 'student') return fromProfile;
    const fromAuth = String(user?.displayName || '').trim();
    if (fromAuth && fromAuth.toLowerCase() !== 'student') return fromAuth;
    const fromEmail = user?.email ? user.email.split('@')[0].trim() : '';
    if (fromEmail) return fromEmail;
    return fromProfile || fromAuth || 'Student';
  }, [profile, user]);
  const studentNameRef = useRef(resolveStudentProfileName);
  studentNameRef.current = resolveStudentProfileName;

  const resolveStudentAvatar = useCallback((): string | null => {
    const pAny = profile as any;
    return (
      resolveCosmeticItemId(pAny?.equipped?.avatar, 'avatar') ||
      resolveCosmeticItemId(pAny?.equippedAvatar, 'avatar') ||
      resolveCosmeticItemId(pAny?.avatar, 'avatar') ||
      null
    );
  }, [profile]);

  const handleViewMyExistingResult = useCallback(async () => {
    if (!testId) return;
    setLoadingMyResult(true);
    try {
      const { attempt, test: testMeta } = await getMyTestAttemptForTest(testId);
      if (testMeta) {
        setTest(testMeta);
      }
      if (attempt) {
        setScoreResult({
          attemptId: attempt.id,
          testTitle: attempt.testTitle || testMeta?.title || test?.title || 'Boardly Arena Drill',
          subject: attempt.subject || testMeta?.subject || test?.subject || 'General',
          captainName: attempt.captainName || testMeta?.captainName || test?.captainName || 'Captain',
          crewName: testMeta?.crewName || test?.crewName || 'Boardly Arena Crew',
          studentName: attempt.userName || attempt.studentName || studentNameRef.current(),
          date: attempt.date,
          score: attempt.score,
          totalQuestions:
            attempt.totalQuestions ||
            testMeta?.questionCount ||
            (attempt.gradedQuestions?.length ?? 0),
          percentage: attempt.percentage,
          timeTakenSeconds: attempt.timeTakenSeconds || 0,
          gradedQuestions: attempt.gradedQuestions || [],
        });
        setAlreadyAttemptedInfo(null);
        setSubmitted(true);
      }
    } catch (err: any) {
      showApiToast(err?.rawMessage || err?.message || 'Could not load your drill result.', 'error');
    } finally {
      setLoadingMyResult(false);
    }
  }, [testId, test, resolveStudentProfileName]);

  useEffect(() => {
    let active = true;
    getAllPublicGrandLineTests()
      .then((list) => {
        if (active) {
          setOtherTests(list.filter((t) => t.id !== testId));
        }
      })
      .catch(() => {
        // non-fatal
      });
    return () => {
      active = false;
    };
  }, [testId]);

  useEffect(() => {
    if (!testId) {
      setNotFound(true);
      setLoading(false);
      return;
    }
    if (!authReady) {
      setLoading(true);
      return;
    }
    let active = true;
    // Reset ALL test states so switching from Test A to Test B never retains stale answers/results
    setLoading(true);
    setTest(null);
    deadlineRef.current = null;
    questionDeadlineRef.current = null;
    setQuestionDeadlineAt(null);
    setTimeLeftSec(0);
    setQuestionTimeLeftSec(0);
    setSavingAnswer(false);
    syncingProgressRef.current = false;
    progressRetryAfterRef.current = 0;
    setCurrentIndex(0);
    setAnswers({});
    setSubmitting(false);
    submittingRef.current = false;
    setSubmitted(false);
    setScoreResult(null);
    setNotFound(false);
    setLoadError(null);
    setAlreadyAttemptedInfo(null);
    setNotLiveInfo(null);

    if (isResultMode) {
      getMyTestAttemptForTest(testId)
        .then(({ attempt, test: testMeta }) => {
          if (!active) return;
          if (testMeta) setTest(testMeta);
          if (attempt) {
            setScoreResult({
              attemptId: attempt.id,
              testTitle: attempt.testTitle || testMeta?.title || 'Boardly Arena Drill',
              subject: attempt.subject || testMeta?.subject || 'General',
              captainName: attempt.captainName || testMeta?.captainName || 'Captain',
              crewName: testMeta?.crewName || 'Boardly Arena Crew',
              studentName: attempt.userName || attempt.studentName || studentNameRef.current(),
              date: attempt.date,
              score: attempt.score,
              totalQuestions:
                attempt.totalQuestions ||
                testMeta?.questionCount ||
                (attempt.gradedQuestions?.length ?? 0),
              percentage: attempt.percentage,
              timeTakenSeconds: attempt.timeTakenSeconds || 0,
              gradedQuestions: attempt.gradedQuestions || [],
            });
            setSubmitted(true);
          }
        })
        .catch((err: any) => {
          if (!active) return;
          if (err?.status === 404) {
            setNotFound(true);
          } else {
            setLoadError(
              sanitizeUserErrorMessage(
                err,
                'Something went wrong. Please try again.',
                'GrandLineTestRunnerPage.loadResult'
              )
            );
          }
        })
        .finally(() => {
          if (active) setLoading(false);
        });
      return () => {
        active = false;
      };
    }

    getAmbassadorTestById(testId, false, { silentErrorToast: true })
      .then(async (res) => {
        if (!active) return;
        if (!res) {
          setNotFound(true);
          return;
        }
        loadedIdentityRef.current = attemptIdentity;
        setTest(res);
        const durationSec = (res.durationMinutes || 20) * 60;
        const serverNow = getServerNowMs();
        const startedAt = res.attemptStartedAt ?? serverNow;
        const deadlineAt = res.attemptDeadlineAt ?? (serverNow + durationSec * 1000);
        // Keep the timer anchored to server time, not the device's wall clock.
        startTimeRef.current = Date.now() - Math.max(0, serverNow - startedAt);
        deadlineRef.current = Date.now() + Math.max(0, deadlineAt - serverNow);
        setTimeLeftSec(Math.max(0, Math.ceil((deadlineAt - serverNow) / 1000)));
        const progress = await getArenaQuestionProgress(res.id);
        if (!active) return;
        setCurrentIndex(Math.max(0, Math.min(res.questions.length - 1, Number(progress.currentPosition || 0))));
        setAnswers(progress.answers || {});
        setQuestionDeadlineAt(Number(progress.questionDeadlineAt || 0));
        if (progress.status === 'completed' || progress.status === 'expired') {
          // The server has closed the question sequence; submit the server-recorded answers.
          window.setTimeout(() => { void finishRef.current(); }, 0);
        }

        notifyTestStarted({
          attemptId: res.id,
          studentName: studentNameRef.current(),
          testName: res.title || 'Boardly Arena Captain Drill',
          universityPattern: res.crewName || 'Boardly Arena Drill',
          subjectScope: res.subject || 'General',
          totalQuestions: res.questions?.length || res.questionCount || 10,
          durationMinutes: res.durationMinutes || 20,
        });
      })
      .catch((err: any) => {
        if (!active) return;
        const errCode = err?.code || err?.data?.code;
        recordServerTimeOffset(err?.data?.serverTimeMs);
        if (err?.status === 409 || errCode === 'ALREADY_ATTEMPTED' || err?.data?.state === 'already_attempted') {
          setAlreadyAttemptedInfo({
            message: DEFAULT_ALREADY_ATTEMPTED_MSG,
            attemptId: err?.attemptId || err?.data?.attemptId,
            attempt: err?.attempt || err?.data?.attempt,
          });
        } else if (err?.status === 403 && errCode === 'TEST_NOT_LIVE') {
          const eff = err?.data?.effectiveStatus || 'ended';
          if (eff === 'draft') {
            setNotFound(true);
          } else {
            setNotLiveInfo({
              effectiveStatus: eff === 'scheduled' ? 'scheduled' : 'ended',
              startAt: err?.data?.startAt ?? null,
              endAt: err?.data?.endAt ?? null,
              message:
                err?.rawMessage ||
                err?.message ||
                (eff === 'scheduled'
                  ? 'This Boardly Arena test has not started yet.'
                  : 'This Boardly Arena test has ended and can no longer be started.'),
            });
          }
        } else if (err?.status === 404 || errCode === 'NOT_FOUND') {
          setNotFound(true);
        } else {
          setLoadError(
            sanitizeUserErrorMessage(
              err,
              'Something went wrong. Please try again.',
              'GrandLineTestRunnerPage.loadDrill'
            )
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [testId, isResultMode, authReady, attemptIdentity, retryCount]);

  // Automatically transition from Scheduled -> Live without page reload when startAt is reached
  useEffect(() => {
    if (
      notLiveInfo &&
      notLiveInfo.effectiveStatus === 'scheduled' &&
      notLiveInfo.startAt &&
      nowMs >= notLiveInfo.startAt
    ) {
      setRetryCount((c) => c + 1);
    }
  }, [notLiveInfo, nowMs]);

  const handleFinish = useCallback(async (keepalive = false) => {
    if (!test || submitted || submitting || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);

    const elapsedSec = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
    const answerArray = test.questions.map((_, idx) =>
      answers[idx] !== undefined ? answers[idx] : -1
    );
    const studentName = resolveStudentProfileName();
    const studentAvatar = resolveStudentAvatar();

    try {
      const attempt = await submitAmbassadorTestAttempt({
        testId: test.id,
        answers: answerArray,
        timeTakenSeconds: elapsedSec,
        userName: studentName,
        userAvatar: studentAvatar,
        keepalive,
      });

      setScoreResult({
        attemptId: attempt.id,
        testTitle: attempt.testTitle || test.title,
        subject: attempt.subject || test.subject,
        captainName: attempt.captainName || test.captainName,
        crewName: test.crewName || 'Boardly Arena Crew',
        studentName: attempt.userName || attempt.studentName || studentName,
        date: attempt.date,
        score: attempt.score,
        totalQuestions: attempt.totalQuestions || test.questions.length,
        percentage: attempt.percentage,
        timeTakenSeconds: attempt.timeTakenSeconds || elapsedSec,
        gradedQuestions:
          attempt.gradedQuestions ||
          test.questions.map((q, idx) => ({
            id: q.id,
            position: idx,
            question: q.question,
            options: q.options,
            selectedIndex: answers[idx] ?? -1,
            correctIndex: q.correctIndex ?? 0,
            isCorrect: (answers[idx] ?? -1) === (q.correctIndex ?? 0),
            explanation: q.explanation,
          })),
      });
      setSubmitted(true);

      const gradedList =
        attempt.gradedQuestions ||
        test.questions.map((q, idx) => ({
          id: q.id,
          position: idx,
          question: q.question,
          options: q.options,
          selectedIndex: answers[idx] ?? -1,
          correctIndex: q.correctIndex ?? 0,
          isCorrect: (answers[idx] ?? -1) === (q.correctIndex ?? 0),
          explanation: q.explanation,
          subject: test.subject || 'General',
        }));

      const totalQ = attempt.totalQuestions || test.questions.length;
      const attemptedCount = answerArray.filter((a) => a >= 0).length;
      const correctCount = gradedList.filter((g) => g.isCorrect).length;
      const wrongCount = Math.max(0, attemptedCount - correctCount);

      recordCompletedPracticeForStreak(user?.uid, {
        mcqsSolved: attemptedCount || totalQ,
        completedAt: attempt.date || new Date().toISOString(),
        source: 'grandline',
      });

      const answeredMcqIds = test.questions
        .map((q, idx) => ((answers[idx] ?? -1) >= 0 ? String(q.id || `${test.id}:${idx}`) : ''))
        .filter(Boolean);
      if (answeredMcqIds.length > 0) {
        void trackStreakBatch('mcq', answeredMcqIds).catch(() => {});
      }

      notifyTestCompleted({
        attemptId: attempt.id || test.id,
        studentName: attempt.userName || attempt.studentName || studentName,
        testName: attempt.testTitle || test.title || 'Boardly Arena Drill',
        universityPattern: test.crewName || 'Boardly Arena Examiner Test',
        subjectScope: attempt.subject || test.subject || 'General',
        durationSeconds: attempt.timeTakenSeconds || elapsedSec,
        totalQuestions: totalQ,
        attempted: attemptedCount,
        correct: correctCount,
        wrong: wrongCount,
        score: attempt.score,
        maxMarks: totalQ,
        percentage: attempt.percentage,
        subjectBreakdown: computeSubjectBreakdownFromQuestions(gradedList as any),
        reviewPath: `/grand-line/test/${encodeURIComponent(test.id)}/result`,
      });
    } catch (err: any) {
      if (err?.status === 409 || err?.code === 'ALREADY_ATTEMPTED') {
        setAlreadyAttemptedInfo({
          message: err?.rawMessage || err?.data?.message || DEFAULT_ALREADY_ATTEMPTED_MSG,
          attemptId: err?.attemptId || err?.data?.attemptId,
          attempt: err?.attempt || err?.data?.attempt,
        });
      } else {
        showApiToast(err?.rawMessage || err?.message || 'Failed to submit test attempt.', 'error');
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [test, submitted, submitting, answers, resolveStudentProfileName, resolveStudentAvatar, user?.uid]);

  // Absolute deadline survives throttled background tabs. Do not submit inside a state updater.
  const finishRef = useRef(handleFinish);
  finishRef.current = handleFinish;
  useEffect(() => {
    if (!test || isResultMode || submitted || alreadyAttemptedInfo || deadlineRef.current === null) return;
    let expired = false;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil(((deadlineRef.current ?? Date.now()) - Date.now()) / 1000));
      setTimeLeftSec(remaining);
      if (remaining === 0 && !expired) {
        expired = true;
        void finishRef.current();
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('focus', tick);
    };
  }, [test, isResultMode, submitted, alreadyAttemptedInfo]);

  // The server owns each question deadline. The browser only displays it and asks the server to advance.
  useEffect(() => {
    if (!test || isResultMode || submitted || alreadyAttemptedInfo || deadlineRef.current === null || questionDeadlineAt === null) return;
    questionDeadlineRef.current = Date.now() + Math.max(0, questionDeadlineAt - getServerNowMs());
    const tick = () => {
      const now = Date.now();
      const questionDeadline = questionDeadlineRef.current ?? now;
      const remaining = Math.max(0, Math.ceil((questionDeadline - now) / 1000));
      setQuestionTimeLeftSec(remaining);
      if (remaining > 0 || syncingProgressRef.current || Date.now() < progressRetryAfterRef.current) return;
      syncingProgressRef.current = true;
      getArenaQuestionProgress(test.id)
        .then((progress) => {
          progressRetryAfterRef.current = 0;
          questionDeadlineRef.current = Date.now() + Math.max(250, Number(progress.questionDeadlineAt || 0) - getServerNowMs());
          setAnswers(progress.answers || {});
          setCurrentIndex(Math.max(0, Math.min(test.questions.length, Number(progress.currentPosition || 0))));
          setQuestionDeadlineAt(Number(progress.questionDeadlineAt || 0));
          if (progress.status === 'completed' || progress.status === 'expired') {
            void finishRef.current();
          }
        })
        .catch((error) => {
          progressRetryAfterRef.current = Date.now() + 2000;
          // Do not advance locally when the server cannot confirm the next question.
          showApiToast('Could not verify the next question. Please check your connection.', 'error');
          console.warn('[Arena] Question progress sync failed:', error);
        })
        .finally(() => {
          syncingProgressRef.current = false;
        });
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [test?.id, test?.questions.length, questionDeadlineAt, isResultMode, submitted, alreadyAttemptedInfo]);

  // Submit when the candidate leaves the active tab/app or the page is being closed.
  // The in-flight guard makes visibilitychange + pagehide idempotent.
  useEffect(() => {
    if (!test || isResultMode || submitted || alreadyAttemptedInfo || loading || deadlineRef.current === null) return;
    const submitWhenHidden = () => {
      if (document.visibilityState === 'hidden') void finishRef.current(true);
    };
    const submitOnPageHide = () => { void finishRef.current(true); };
    document.addEventListener('visibilitychange', submitWhenHidden);
    window.addEventListener('pagehide', submitOnPageHide);
    window.addEventListener('popstate', submitOnPageHide);
    return () => {
      document.removeEventListener('visibilitychange', submitWhenHidden);
      window.removeEventListener('pagehide', submitOnPageHide);
      window.removeEventListener('popstate', submitOnPageHide);
    };
  }, [test?.id, isResultMode, submitted, alreadyAttemptedInfo, loading]);
  if (loading) {
    return null;
  }

  // Show 404 screen ONLY when the API genuinely returned 404
  if (notFound) {
    return <NotFoundPage />;
  }

  // Friendly Scheduled or Ended screen (HTTP 403 TEST_NOT_LIVE)
  if (notLiveInfo && !submitted) {
    const isScheduled = notLiveInfo.effectiveStatus === 'scheduled';
    const countdown =
      isScheduled && notLiveInfo.startAt && notLiveInfo.startAt > nowMs
        ? formatLiveCountdown(notLiveInfo.startAt, nowMs)
        : null;

    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-lg w-full rounded-2xl bg-[var(--card)] border border-[var(--border)] p-6 sm:p-8 text-center space-y-5">
          <div
            className={`w-14 h-14 rounded-2xl flex items-center justify-center mx-auto border ${
              isScheduled
                ? 'bg-[var(--warning-bg)] border-[var(--warning-border)] text-[var(--warning)]'
                : 'bg-[var(--surface-raised)] border-[var(--border)] text-[var(--text-muted)]'
            }`}
          >
            {isScheduled ? <Calendar size={28} /> : <Clock size={28} />}
          </div>

          <div className="space-y-2">
            <span
              className={`inline-block text-[11px] font-heading uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${
                isScheduled
                  ? 'bg-[var(--warning-bg)] text-[var(--warning)] border-[var(--warning-border)]'
                  : 'bg-[var(--surface-raised)] text-[var(--text-muted)] border-[var(--border)]'
              }`}
            >
              {isScheduled ? 'Scheduled' : 'Ended'}
            </span>
            <h1 className="text-lg sm:text-xl font-bold text-[var(--text)]">
              {isScheduled ? 'Test Has Not Started Yet' : 'This Test Has Ended'}
            </h1>
            <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed">
              {isScheduled && notLiveInfo.startAt
                ? `Starts on ${formatPktDateTime(notLiveInfo.startAt)}${
                    countdown ? ` • Starts in ${countdown}` : ''
                  }`
                : notLiveInfo.endAt
                ? `Ended on ${formatPktDateTime(notLiveInfo.endAt)}. New attempts are closed, but results and leaderboards remain visible.`
                : notLiveInfo.message}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              to={`/grand-line/test/${encodeURIComponent(testId)}`}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[var(--accent)] text-white text-xs sm:text-sm font-bold hover:opacity-95 inline-flex items-center justify-center gap-2"
            >
              <Trophy size={15} />
              <span>View Test Info &amp; Leaderboard</span>
            </Link>
            <Link
              to="/grand-line"
              replace
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs sm:text-sm font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] inline-flex items-center justify-center gap-2"
            >
              <ArrowLeft size={15} />
              <span>Back to Boardly Arena</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Friendly ALREADY_ATTEMPTED screen (HTTP 409)
  if (alreadyAttemptedInfo && !submitted) {
    const prevAttempt = alreadyAttemptedInfo.attempt;
    const hasScore =
      prevAttempt &&
      typeof prevAttempt.score === 'number' &&
      typeof prevAttempt.totalQuestions === 'number';
    const prevPct =
      prevAttempt && typeof prevAttempt.percentage === 'number'
        ? prevAttempt.percentage
        : hasScore && (prevAttempt.totalQuestions || 0) > 0
        ? Math.round(((prevAttempt.score || 0) / (prevAttempt.totalQuestions || 1)) * 100)
        : null;

    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-lg w-full rounded-2xl bg-[var(--card)] border border-[var(--border)] p-6 sm:p-8 text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-[var(--success-bg)] border border-[var(--success-border)] text-[var(--success)] flex items-center justify-center mx-auto">
            <FileCheck2 size={28} />
          </div>

          <div className="space-y-2">
            <span className="inline-block text-[11px] font-heading uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[var(--success-bg)] text-[var(--success)] border border-[var(--success-border)]">
              Attempted
            </span>
            <h1 className="text-lg sm:text-xl font-bold text-[var(--text)]">
              {prevAttempt?.testTitle || 'Drill Already Completed'}
            </h1>
            <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed">
              Each Boardly Arena test can only be attempted once.
            </p>
          </div>

          {hasScore && (
            <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-4 flex items-center justify-around gap-4">
              <div>
                <span className="text-[11px] font-heading uppercase text-[var(--muted)] block">
                  Previous Score
                </span>
                <span className="text-xl sm:text-2xl font-extrabold text-[var(--text)] tabular-nums">
                  {prevAttempt.score} / {prevAttempt.totalQuestions}
                </span>
              </div>
              <div className="h-8 w-px bg-[var(--border)]" />
              <div>
                <span className="text-[11px] font-heading uppercase text-[var(--muted)] block">
                  Accuracy
                </span>
                <span className="text-xl sm:text-2xl font-extrabold text-[var(--accent)] tabular-nums">
                  {prevPct ?? 0}%
                </span>
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row flex-wrap items-center justify-center gap-3 pt-2">
            {loadingMyResult ? (
              <div className="w-full sm:w-64 p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
                <BubbleLoader
                  variant="inline"
                  loading={loadingMyResult}
                  messages={['Loading your verified drill report...']}
                />
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleViewMyExistingResult}
                  disabled={loadingMyResult}
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[var(--accent)] text-white text-xs sm:text-sm font-bold hover:opacity-95 disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Eye size={15} />
                  <span>View Result</span>
                </button>

                <PdfDownloadButton
                  variant="secondary"
                  label={isAdmin ? 'Download Report' : 'Download PDF'}
                  className="w-full sm:w-auto px-5 py-2.5 text-xs sm:text-sm font-semibold"
                  onDownload={async (onProgress, signal) => {
                    const { downloadDrillResultPdfByTestId } = await import(
                      '@/utils/testPdfExporter'
                    );
                    await downloadDrillResultPdfByTestId(
                      testId,
                      prevAttempt as AmbassadorTestAttempt | undefined,
                      resolveStudentProfileName(),
                      onProgress,
                      signal,
                      false
                    );
                    showApiToast('Result PDF downloaded successfully!', 'success');
                  }}
                />

                {isAdmin && (
                  <PdfDownloadButton
                    variant="outline"
                    label="Download Answer Key"
                    className="w-full sm:w-auto px-5 py-2.5 text-xs sm:text-sm font-semibold border-[var(--success-border)] text-[var(--success)] hover:bg-[var(--success-bg)]"
                    onDownload={async (onProgress, signal) => {
                      const { downloadDrillResultPdfByTestId } = await import(
                        '@/utils/testPdfExporter'
                      );
                      await downloadDrillResultPdfByTestId(
                        testId,
                        prevAttempt as AmbassadorTestAttempt | undefined,
                        resolveStudentProfileName(),
                        onProgress,
                        signal,
                        true
                      );
                      showApiToast('Answer Key PDF downloaded successfully!', 'success');
                    }}
                  />
                )}
              </>
            )}

            {otherTests.length > 0 && (
              <Link
                to={routes.grandLineTestRun(otherTests[0].id)}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs sm:text-sm font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] inline-flex items-center justify-center gap-2"
              >
                <span>Next Drill: {otherTests[0].title}</span>
                <ArrowRight size={15} />
              </Link>
            )}

            <Link
              to="/grand-line"
              replace
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs sm:text-sm font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] inline-flex items-center justify-center gap-2"
            >
              <ArrowLeft size={15} />
              <span>Back to Boardly Arena</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (submitted && scoreResult) {
    const {
      testTitle,
      subject,
      captainName,
      crewName,
      score,
      totalQuestions,
      percentage,
      timeTakenSeconds,
      gradedQuestions,
    } = scoreResult;
    const takenMins = Math.floor((timeTakenSeconds || 0) / 60);
    const takenSecs = (timeTakenSeconds || 0) % 60;

    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] py-8 px-4 sm:px-6">
        <div className="max-w-3xl mx-auto space-y-6">
          {/* Score Summary Card */}
          <div className="rounded-2xl bg-[var(--card)] border border-[var(--border)] p-6 sm:p-8 text-center">
            <div className="w-14 h-14 rounded-2xl bg-[var(--warning-bg)] text-[var(--warning)] flex items-center justify-center mx-auto mb-3">
              <Trophy size={28} />
            </div>
            <div className="flex items-center justify-center gap-2 flex-wrap mb-1">
              <span className="inline-flex items-center gap-1 text-[11px] font-heading uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[var(--success-bg)] text-[var(--success)] border border-[var(--success-border)]">
                <CheckCircle2 size={12} />
                Attempted
              </span>
              <span className="text-[11px] font-heading uppercase tracking-wider text-[var(--muted)]">
                {crewName} • {subject}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--text)] mt-1">{testTitle}</h1>
            <p className="text-3xl sm:text-4xl font-extrabold text-[var(--accent)] mt-4 tabular-nums">
              {score} / {totalQuestions}{' '}
              <span className="text-lg font-semibold text-[var(--muted)]">({percentage}%)</span>
            </p>
            <p className="text-xs text-[var(--muted)] mt-2">
              Created by Captain {captainName} • Time taken:{' '}
              {takenMins > 0 ? `${takenMins}m ${takenSecs}s` : `${takenSecs}s`}
            </p>
            <p className="text-[11px] text-[var(--muted)] mt-1">
              Each Boardly Arena test can only be attempted once.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
              <PdfDownloadButton
                label={isAdmin ? 'Download My Report' : 'Download PDF'}
                onDownload={async (onProgress, signal) => {
                  if (!scoreResult) return;
                  const { exportDrillResultToPdf } = await import('@/utils/testPdfExporter');
                  await exportDrillResultToPdf({
                    testId: testId || test?.id,
                    testTitle: scoreResult.testTitle,
                    subject: scoreResult.subject,
                    studentName: scoreResult.studentName || resolveStudentProfileName(),
                    date: scoreResult.date,
                    score: scoreResult.score,
                    totalQuestions: scoreResult.totalQuestions,
                    percentage: scoreResult.percentage,
                    timeTakenSeconds: scoreResult.timeTakenSeconds,
                    gradedQuestions: scoreResult.gradedQuestions,
                    signal,
                    onProgress,
                    isAdminAnswerKey: false,
                  });
                  showApiToast('Result PDF downloaded successfully!', 'success');
                }}
              />

              {isAdmin && (
                <PdfDownloadButton
                  variant="outline"
                  label="Download Answer Key"
                  className="border-[var(--success-border)] text-[var(--success)] hover:bg-[var(--success-bg)]"
                  onDownload={async (onProgress, signal) => {
                    if (!scoreResult) return;
                    const { exportDrillResultToPdf } = await import('@/utils/testPdfExporter');
                    await exportDrillResultToPdf({
                      testId: testId || test?.id,
                      testTitle: scoreResult.testTitle,
                      subject: scoreResult.subject,
                      studentName: scoreResult.studentName || resolveStudentProfileName(),
                      adminName: resolveStudentProfileName(),
                      date: scoreResult.date,
                      score: scoreResult.score,
                      totalQuestions: scoreResult.totalQuestions,
                      percentage: scoreResult.percentage,
                      timeTakenSeconds: scoreResult.timeTakenSeconds,
                      gradedQuestions: scoreResult.gradedQuestions,
                      signal,
                      onProgress,
                      isAdminAnswerKey: true,
                    });
                    showApiToast('Answer Key PDF downloaded successfully!', 'success');
                  }}
                />
              )}

              <Link
                to="/grand-line/leaderboard"
                className="px-4 py-2.5 rounded-xl bg-[var(--warning-bg)] border border-[var(--warning-border)] text-[var(--warning)] text-xs font-semibold hover:opacity-90 flex items-center gap-1.5"
              >
                <Trophy size={14} />
                <span>View Leaderboard</span>
              </Link>

              {otherTests.length > 0 && (
                <Link
                  to={routes.grandLineTestRun(otherTests[0].id)}
                  className="px-4 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] flex items-center gap-1.5"
                >
                  <span>Next Drill</span>
                  <ArrowRight size={14} />
                </Link>
              )}

              <Link
                to="/grand-line"
                className="px-4 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] flex items-center gap-1.5"
              >
                <Compass size={14} />
                <span>Back to Boardly Arena</span>
              </Link>
            </div>
          </div>

          {/* Detailed Question Review */}
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-sm font-bold text-[var(--text)]">
                Answer Key &amp; Explanations
              </h2>
              <span className="text-xs font-mono text-[var(--muted)]">
                {gradedQuestions.length} Questions
              </span>
            </div>
            {gradedQuestions.map((q, idx) => {
              const userChoice = q.selectedIndex;
              const isCorrect = q.isCorrect;
              return (
                <div
                  key={q.id || idx}
                  className="rounded-2xl bg-[var(--card)] border border-[var(--border)] p-4 sm:p-5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-xs font-mono font-bold text-[var(--muted)]">
                      Q{idx + 1}.
                    </span>
                    {isCorrect ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--success)]">
                        <CheckCircle2 size={13} /> Correct
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--danger)]">
                        <XCircle size={13} /> {userChoice === -1 ? 'Wrong (Skipped)' : 'Wrong'}
                      </span>
                    )}
                  </div>
                  <div dir="auto" className="text-sm font-medium text-[var(--text)]">
                    <MathText text={q.question} />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {q.options.map((opt, optIdx) => {
                      const isRightOpt = optIdx === q.correctIndex;
                      const isUserOpt = optIdx === userChoice;
                      let cls = 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)]';
                      if (isRightOpt) {
                        cls = 'border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success)] font-semibold';
                      } else if (isUserOpt && !isRightOpt) {
                        cls = 'border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger)]';
                      }
                      return (
                        <div
                          key={optIdx}
                          dir="auto"
                          className={`px-3 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 ${cls}`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono font-bold shrink-0">
                              {String.fromCharCode(65 + optIdx)}.
                            </span>
                            <MathText text={opt} />
                          </div>
                          {isRightOpt && (
                            <span className="text-[10px] font-heading uppercase px-1.5 py-0.5 rounded bg-[var(--success-bg)] border border-[var(--success-border)] text-[var(--success)] shrink-0">
                              Correct
                            </span>
                          )}
                          {isUserOpt && !isRightOpt && (
                            <span className="text-[10px] font-heading uppercase px-1.5 py-0.5 rounded bg-[var(--danger-bg)] border border-[var(--danger-border)] text-[var(--danger)] shrink-0">
                              Your Answer
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {q.explanation && (
                    <div
                      dir="auto"
                      className="p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs text-[var(--muted)]"
                    >
                      <span className="font-semibold text-[var(--text)]">Explanation: </span>
                      <MathText text={q.explanation} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  if (loadError || !test || test.questions.length === 0) {
    return (
      <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl bg-[var(--card)] border border-[var(--border)] p-6 text-center">
          <AlertCircle size={32} className="mx-auto text-[var(--warning)] mb-3" />
          <h1 className="text-base font-bold text-[var(--text)]">Test Not Available</h1>
          <p className="text-xs text-[var(--muted)] mt-1">
            {loadError || 'This test has no questions yet.'}
          </p>
          <div className="mt-4 flex items-center justify-center gap-3 flex-wrap">
            {loadError && (
              <button
                type="button"
                onClick={() => setRetryCount((c) => c + 1)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-bold cursor-pointer"
              >
                <RefreshCw size={14} />
                <span>Retry</span>
              </button>
            )}
            <Link
              to="/grand-line"
              replace
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] text-xs font-bold"
            >
              <ArrowLeft size={14} />
              <span>Back to Boardly Arena</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const totalQ = test.questions.length;
  const currentQ = test.questions[currentIndex] || test.questions[0];
  const mins = Math.floor(timeLeftSec / 60);
  const secs = timeLeftSec % 60;

  return (
    <div
      data-fullscreen-modal="true"
      className="bah-fullscreen fixed inset-0 h-[100dvh] max-h-[100dvh] w-full z-[9999] overflow-hidden bg-[var(--bg)] text-[var(--text)] flex flex-col"
    >
      {/* Top Bar */}
      <header className="shrink-0 z-20 floating-blur backdrop-blur-lg border-b border-[var(--border)] px-4 sm:px-6 py-3">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={savingAnswer || submitting}
                onClick={() => { void handleFinish(); }}
                className="text-xs text-[var(--muted)] hover:text-[var(--text)] flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <ArrowLeft size={14} /> Submit &amp; Exit
              </button>
              <span className="text-[var(--border)]">•</span>
              <span className="text-xs font-mono text-[var(--accent)] truncate">
                {test.crewName}
              </span>
            </div>
            <h1 className="text-sm sm:text-base font-bold text-[var(--text)] truncate">
              {test.title}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="px-3 py-1.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] flex items-center gap-1.5 text-xs font-mono font-bold tabular-nums">
              <Clock size={14} className={timeLeftSec < 60 ? 'text-[var(--danger)] animate-pulse' : 'text-[var(--muted)]'} />
              <span className={timeLeftSec < 60 ? 'text-[var(--danger)]' : 'text-[var(--text)]'}>
                {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
              </span>
            </div>
            {submitting ? (
              <div className="w-48 px-2.5 py-1.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
                <BubbleLoader
                  variant="inline"
                  loading={submitting}
                  messages={['Checking your answers...']}
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={handleFinish}
                disabled={submitting || savingAnswer}
                className="px-3.5 py-1.5 rounded-xl bg-[var(--accent)] text-white text-xs font-bold hover:opacity-95 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
              >
                Submit Test
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Fixed Progress Bar */}
      <div className="shrink-0 max-w-3xl w-full mx-auto px-4 sm:px-6 pt-4 pb-2 space-y-2">
        <div className="flex items-center justify-between text-xs text-[var(--muted)]">
          <span className="font-mono font-semibold tabular-nums">
            Question {currentIndex + 1} of {totalQ}
          </span>
          <span className="tabular-nums flex items-center gap-3">
            <span className={questionTimeLeftSec <= 10 ? 'text-[var(--danger)] font-bold' : ''}>Question time left: {String(Math.floor(questionTimeLeftSec / 60)).padStart(2, '0')}:{String(questionTimeLeftSec % 60).padStart(2, '0')}</span>
            <span>{Object.keys(answers).length} / {totalQ} answered</span>
          </span>
        </div>
        <p className="text-[10px] text-[var(--muted)]">Switching tabs, using browser Back, or leaving this page automatically submits your attempt.</p>
        <div className="w-full h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
          <div
            className="h-full bg-[var(--accent)] transition-all duration-200"
            style={{ width: `${((currentIndex + 1) / totalQ) * 100}%` }}
          />
        </div>
      </div>

      {/* Scrollable Question Area */}
      <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain max-w-3xl w-full mx-auto px-4 sm:px-6 py-4">
        <div className="rounded-2xl bg-[var(--card)] border border-[var(--border)] p-5 sm:p-6 space-y-5">
          <div dir="ltr" className="text-base sm:text-lg font-medium text-[var(--text)] leading-relaxed">
            <MathText text={currentQ.question} />
          </div>

          <div className="space-y-2.5">
            {repairSplitOrGarbledMcqOptions(currentQ.options).map((opt, idx) => {
              const selected = answers[currentIndex] === idx;
              return (
                <button
                  key={idx}
                  type="button"
                  dir="ltr"
                  disabled={savingAnswer || submitting}
                  onClick={() => {
                    if (answers[currentIndex] === idx) return;
                    setSavingAnswer(true);
                    void saveArenaQuestionAnswer(test.id, currentIndex, currentQ.id, idx)
                      .then((progress) => {
                        setAnswers(progress.answers || {});
                        setQuestionDeadlineAt(Number(progress.questionDeadlineAt || 0));
                      })
                      .catch((error) => {
                        showApiToast(error?.message || 'Your answer could not be saved. Please try again.', 'error');
                        void getArenaQuestionProgress(test.id).then((progress) => {
                          setAnswers(progress.answers || {});
                          setCurrentIndex(Math.max(0, Math.min(test.questions.length - 1, Number(progress.currentPosition || 0))));
                          setQuestionDeadlineAt(Number(progress.questionDeadlineAt || 0));
                        }).catch(() => {});
                      })
                      .finally(() => setSavingAnswer(false));
                  }}
                  className={`w-full text-left p-3.5 sm:p-4 rounded-xl border transition-all flex items-center gap-3 cursor-pointer ${
                    selected
                      ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--text)] font-semibold'
                      : 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[var(--accent)]/40'
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-mono font-bold shrink-0 ${
                      selected
                        ? 'bg-[var(--accent)] text-white'
                        : 'bg-[var(--card)] border border-[var(--border)] text-[var(--muted)]'
                    }`}
                  >
                    {String.fromCharCode(65 + idx)}
                  </span>
                  <span className="text-xs sm:text-sm">
                    <MathText text={opt} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </main>

      {/* Fixed Navigation Footer */}
      <footer className="shrink-0 bg-[var(--bg)] border-t border-[var(--border)] px-4 sm:px-6 py-3.5 pb-[max(14px,env(safe-area-inset-bottom,14px))]">
        <div className="max-w-3xl w-full mx-auto flex items-center justify-between gap-3">
          <div className="text-[11px] font-semibold text-[var(--muted)]">Question {currentIndex + 1} / {totalQ}</div>

          {currentIndex < totalQ - 1 ? (
            <button
              type="button"
              disabled={savingAnswer || submitting}
              onClick={() => {
                setSavingAnswer(true);
                void advanceArenaQuestion(test.id, currentIndex)
                  .then((progress) => {
                    setAnswers(progress.answers || {});
                    setCurrentIndex(Math.max(0, Math.min(totalQ - 1, Number(progress.currentPosition || 0))));
                    setQuestionDeadlineAt(Number(progress.questionDeadlineAt || 0));
                    if (progress.status === 'completed' || progress.status === 'expired') void finishRef.current();
                  })
                  .catch((error) => showApiToast(error?.message || 'The next question could not be loaded.', 'error'))
                  .finally(() => setSavingAnswer(false));
              }}
              className="px-5 py-2.5 rounded-xl bg-[var(--accent)] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              Next Question
              <ChevronRight size={15} />
            </button>
          ) : submitting ? (
            <div className="w-56 p-2.5 rounded-xl bg-[var(--card)] border border-[var(--border)]">
              <BubbleLoader
                variant="inline"
                loading={submitting}
                messages={['Checking your answers...']}
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              disabled={submitting || savingAnswer}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 size={15} />
              Finish &amp; Score
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}

export default GrandLineTestRunnerPage;

