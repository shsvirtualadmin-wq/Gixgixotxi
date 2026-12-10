import { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import {
  getAttempt,
  abandonPracticeAttempt,
  fetchQuestionsForAttempt,
  startAttempt,
  saveAttemptProgress,
  submitAttempt,
} from '@/services/testEngine';
import { QuestionCard } from '@/components/test/QuestionCard';
import { QuestionPalette } from '@/components/test/QuestionPalette';
import { DesktopQuestionSidePanel } from '@/components/test/DesktopQuestionSidePanel';
import { ConfirmSubmitModal } from '@/components/test/ConfirmSubmitModal';
import { ErrorState } from '@/components/ui/ErrorState';
import { ButtonLineLoader } from '@/components/ui/LineLoader';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { getUniversityRulesSummary } from '@/constants/universityCriteria';
import { formatSubjectName } from '@/constants/taxonomy';
import {
  X,
  AlertCircle,
  Check,
  Clock,
  Download,
  LayoutGrid,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { BoardlyAd } from '@/components/BoardlyAd';
import type { AttemptDoc, AttemptQuestion } from '@/types/index';
import { notifyTestStarted } from '@/services/emailNotificationService';
import { UniversityLogoBox } from '@/components/ui/UniversityLogoBox';
import {
  fetchUniversities,
  getInitialCachedUniversities,
} from '@/services/universityMcqService';
import type { D1UniversityRow } from '@/constants/d1Universities';
import { useBodyScrollLock } from '@/utils/scrollLock';
import { showApiToast } from '@/lib/api';
import { useLanguage } from '@/contexts/LanguageContext';
import { clearExamDraft, examQuestionSignature, examSecondsLeft, examTimestampMs, normalizeExamProgress, readExamDraft, writeExamDraft, type ExamProgress } from '@/utils/examStudyFlow';

const LOADING_MESSAGES = {
  session: 'Opening your test…',
  questions: 'Loading your questions…',
  starting: 'Getting your test ready…',
} as const;

export function TestRunnerPage() {
  const { attemptId } = useParams<{ attemptId: string }>();
  const { user, isGuest, profile, updateLocalProfile } = useAuth();
  const { t, isRtl } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();

  const [attempt, setAttempt] = useState<AttemptDoc | null>(null);
  const [questions, setQuestions] = useState<AttemptQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [userAnswers, setUserAnswers] = useState<Record<string, number>>({});
  const [flagged, setFlagged] = useState<number[]>([]);
  const [secondsRemaining, setSecondsRemaining] = useState<number | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadingStage, setLoadingStage] = useState<keyof typeof LOADING_MESSAGES>('session');
  const [loadingSlow, setLoadingSlow] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [error, setError] = useState<{ code?: string; message: string; path?: string } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const finalizingRef = useRef(false);

  const isRunningActive = !error;
  useBodyScrollLock(isRunningActive, 'test-runner-page');

  useEffect(() => {
    if (typeof document === 'undefined' || !document.body) return;
    if (isRunningActive) {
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
  }, [isRunningActive]);

  // PDF Download state
  const [pdfUpgradeModalOpen, setPdfUpgradeModalOpen] = useState(false);
  const [pdfLimitMessage, setPdfLimitMessage] = useState<string | null>(null);
  const [pdfSuccessMessage, setPdfSuccessMessage] = useState<string | null>(null);
  const [leaveWarningOpen, setLeaveWarningOpen] = useState(false);
  const [d1Unis, setD1Unis] = useState<D1UniversityRow[]>(() => getInitialCachedUniversities() || []);

  const needsUniversityBranding = !loading && Boolean(attempt?.university && attempt.university !== 'Any');

  useEffect(() => {
    // Logos and pattern summaries are optional; don't compete with question downloads.
    if (!needsUniversityBranding) return;
    let mounted = true;
    fetchUniversities()
      .then((rows) => {
        if (mounted && Array.isArray(rows)) setD1Unis(rows);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [needsUniversityBranding]);

  const effectivePlan = useEffectivePlan();
  const isPro = Boolean(effectivePlan.isPro || effectivePlan.isUnlimited || effectivePlan.isSuperAdmin);
  const isAdmin = Boolean(effectivePlan.isSuperAdmin);
  const isSubjectToDailyLimit = !isPro && !isAdmin;

  const autoSubmittedRef = useRef(false);
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const startTimeRef = useRef<number>(Date.now());
  const questionSignatureRef = useRef('');
  const progressRef = useRef<ExamProgress>({ answers: {}, flagged: [], index: 0 });
  const deadline = attempt?.timed ? examTimestampMs(attempt.endsAt) : null;

  // 0. Leave-Test Interceptor (strict warning only for users subject to daily limits)
  useEffect(() => {
    finalizingRef.current = false;
  }, [attemptId]);

  useEffect(() => {
    if (!isSubjectToDailyLimit || submitting || loading || !attempt || attempt.status === 'completed') {
      return;
    }

    try {
      window.history.pushState({ inTest: true }, '');
    } catch {
      // Ignore history pushState failure in restricted environments
    }

    const handlePopState = () => {
      try {
        window.history.pushState({ inTest: true }, '');
      } catch {
        // Ignore history pushState failure in restricted environments
      }
      setLeaveWarningOpen(true);
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = 'If you leave now, this test will be counted as one of your daily attempts.';
      return e.returnValue;
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isSubjectToDailyLimit, submitting, loading, attempt]);

  // 1. Initial Load & Start
  useEffect(() => {
    if (!attemptId || !user) return;
    const uid = user.uid;
    let isMounted = true;
    setLoadingSlow(false);
    const slowTimer = window.setTimeout(() => setLoadingSlow(true), 5000);

    async function init() {
      try {
        setLoading(true);
        setLoadingStage('session');
        setError(null);
        setAttempt(null);
        setQuestions([]);
        setCurrentIndex(0);
        setUserAnswers({});
        setFlagged([]);
        setSecondsRemaining(null);
        setPaletteOpen(false);
        setConfirmModalOpen(false);
        setSubmitting(false);
        autoSubmittedRef.current = false;

        let currentAttempt: AttemptDoc;
        try {
          currentAttempt = await getAttempt(attemptId!);
        } catch (getErr) {
          const stateAttempt = (location.state as { attempt?: Partial<AttemptDoc> })?.attempt;
          // After an error the server read must succeed before retrying. In
          // particular, the previous start may have succeeded despite a lost reply.
          if (stateAttempt && retryCount === 0) {
            currentAttempt = { id: attemptId!, ...stateAttempt } as AttemptDoc;
          } else {
            throw getErr;
          }
        }
        if (!isMounted) return;

        if (currentAttempt.userId !== user?.uid && currentAttempt.uid !== user?.uid) {
          throw new Error('Attempt not found');
        }

        // If already completed, jump straight to results
        if (currentAttempt.status === 'completed') {
          clearExamDraft(uid, attemptId!);
          navigate(`/test/${attemptId}/result`, { replace: true });
          return;
        }
        if (currentAttempt.status === 'abandoned') {
          clearExamDraft(uid, attemptId!);
          navigate('/dashboard/results', { replace: true });
          return;
        }

        let testQuestions: AttemptQuestion[] = currentAttempt.questions ?? [];

        // If status is preparing or no questions attached, fetch and start
        if (currentAttempt.status === 'preparing' || testQuestions.length === 0) {
          setLoadingStage('questions');
          testQuestions = await fetchQuestionsForAttempt(currentAttempt);
          if (!isMounted) return;
          if (testQuestions.length === 0) {
            setAttempt(currentAttempt);
            setQuestions([]);
            setError({
              code: 'NO_QUESTIONS',
              message: 'Not enough questions yet. Please select another subject or check back soon.',
            });
            setLoading(false);
            return;
          }
          setLoadingStage('starting');
          const { endsAt } = await startAttempt(
            attemptId!,
            testQuestions,
            currentAttempt.durationSeconds,
            currentAttempt.timed
          );
          if (!isMounted) return;
          currentAttempt.endsAt = endsAt;
          currentAttempt.status = 'in_progress';
          currentAttempt.questions = testQuestions;

          if (!isGuest && user && !user.uid.startsWith('guest_')) {
            notifyTestStarted({
              attemptId: attemptId!,
              studentName: user.displayName || undefined,
              testName:
                currentAttempt.title ||
                [currentAttempt.subject, currentAttempt.university].filter(Boolean).join(' — ') ||
                'Boardly Practice Test',
              universityPattern: currentAttempt.university || 'Standard Drill',
              subjectScope: currentAttempt.subject || 'All Subjects',
              totalQuestions: testQuestions.length,
              durationMinutes: currentAttempt.durationSeconds
                ? Math.round(currentAttempt.durationSeconds / 60)
                : undefined,
            });
          }
        }

        const signature = examQuestionSignature(testQuestions);
        questionSignatureRef.current = signature;
        const draft = readExamDraft(uid, attemptId!, signature);
        const restored = normalizeExamProgress(draft ?? {
          answers: currentAttempt.userAnswers ?? {},
          flagged: currentAttempt.flagged ?? [],
        }, testQuestions);
        setAttempt(currentAttempt);
        setQuestions(testQuestions);
        progressRef.current = restored;
        setCurrentIndex(restored.index);
        setUserAnswers(restored.answers);
        setFlagged(restored.flagged);
        const persistedDeadline = currentAttempt.timed ? examTimestampMs(currentAttempt.endsAt) : null;
        startTimeRef.current = examTimestampMs(currentAttempt.startedAt)
          ?? (persistedDeadline !== null
            ? persistedDeadline - currentAttempt.durationSeconds * 1000
            : Date.now());
        setSecondsRemaining(persistedDeadline === null ? null : examSecondsLeft(persistedDeadline, Date.now()));

        setLoading(false);
      } catch (err: unknown) {
        if (!isMounted) return;
        const e = err as { code?: string; message?: string };
        console.error('[TestRunnerPage] Initialization error:', err);
        setError({
          code: e.code,
          message: e.message ?? 'Failed to load test session',
          path: `attempts/${attemptId}`,
        });
        setLoading(false);
      } finally {
        window.clearTimeout(slowTimer);
      }
    }

    init();

    return () => {
      isMounted = false;
      window.clearTimeout(slowTimer);
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    };
  }, [attemptId, user, isGuest, navigate, location.state, retryCount]);

  // 2. Submission Handler
  const handleFinalSubmit = useCallback(async () => {
    if (!attempt || !attemptId || !user || finalizingRef.current) return;
    finalizingRef.current = true;
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    setSubmitting(true);
    try {
      const timeTakenSeconds = Math.max(
        1,
        Math.floor(((deadline === null ? Date.now() : Math.min(Date.now(), deadline)) - startTimeRef.current) / 1000)
      );
      const latest = progressRef.current;
      const resultMetrics = await submitAttempt(
        attemptId, { ...attempt, flagged: latest.flagged }, latest.answers, timeTakenSeconds, user.uid
      );
      clearExamDraft(user.uid, attemptId);
      if (isGuest || user.uid.startsWith('guest_')) {
        const solvedDelta = resultMetrics.correctAnswers + resultMetrics.wrongAnswers;
        updateLocalProfile({
          testsCompleted: Number(profile?.testsCompleted || 0) + 1,
          totalQuestionsSolved: Number(profile?.totalQuestionsSolved || 0) + solvedDelta,
          streak: Math.max(1, Number(profile?.streak || 0)),
        });
      }
      navigate(`/test/${attemptId}/result`, { replace: true });
    } catch (err: unknown) {
      const e = err as { code?: string; message?: string };
      console.error('[TestRunnerPage] Submit error:', err);
      setError({
        code: e.code,
        message: e.message ?? 'Failed to submit test',
      });
      setSubmitting(false);
      setConfirmModalOpen(false);
      finalizingRef.current = false;
    }
  }, [attempt, attemptId, user, isGuest, profile, updateLocalProfile, deadline, navigate]);

  const handleConfirmedExit = useCallback(async () => {
    if (!attemptId || !user || attempt?.status !== 'in_progress' || finalizingRef.current) return;
    finalizingRef.current = true;
    setLeaving(true);
    setLeaveError(null);
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    try {
      await abandonPracticeAttempt(attemptId, user.uid);
      clearExamDraft(user.uid, attemptId);
      showApiToast(t('test.attemptLeftUnsubmitted'), 'success');
      navigate('/dashboard/practice', { replace: true });
    } catch {
      setLeaveError(t('test.attemptExitSaveFailed'));
      setLeaving(false);
      finalizingRef.current = false;
    }
  }, [attempt?.status, attemptId, navigate, t, user]);

  // Use the saved absolute deadline. Callback throttling and tab sleep cannot extend the exam.
  useEffect(() => {
    if (deadline === null) return;
    const tick = () => setSecondsRemaining(examSecondsLeft(deadline, Date.now()));
    tick();
    const interval = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [deadline]);

  useEffect(() => {
    if (secondsRemaining !== 0 || autoSubmittedRef.current || finalizingRef.current || leaveWarningOpen) return;
    autoSubmittedRef.current = true;
    void handleFinalSubmit();
  }, [secondsRemaining, handleFinalSubmit, leaveWarningOpen]);

  // Keep a validated same-tab copy immediately, before the usual network debounce.
  const saveProgress = useCallback((value: ExamProgress, sync: boolean) => {
    if (!attemptId || !user?.uid || finalizingRef.current) return;
    progressRef.current = value;
    writeExamDraft(user.uid, attemptId, questionSignatureRef.current, value);
    if (!sync) return;
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(() => {
      if (!finalizingRef.current) void saveAttemptProgress(attemptId, value.answers, value.flagged);
    }, 1500);
  }, [attemptId, user?.uid]);

  const canEditQuestion = useCallback(() => {
    return !loading && !error && !finalizingRef.current && !questions[currentIndex]?.isUnavailable &&
      (deadline === null || Date.now() < deadline);
  }, [currentIndex, deadline, error, loading, questions]);

  const handleSelectAnswer = useCallback((optionIdx: number) => {
    if (!canEditQuestion() || !questions[currentIndex]?.options[optionIdx]) return;
    const next = { ...progressRef.current, answers: { ...progressRef.current.answers, [currentIndex]: optionIdx } };
    setUserAnswers(next.answers);
    saveProgress(next, true);
  }, [canEditQuestion, currentIndex, questions, saveProgress]);

  const handleClearAnswer = useCallback(() => {
    if (!canEditQuestion()) return;
    const answers = { ...progressRef.current.answers };
    delete answers[currentIndex];
    const next = { ...progressRef.current, answers };
    setUserAnswers(answers);
    saveProgress(next, true);
  }, [canEditQuestion, currentIndex, saveProgress]);

  const handleToggleFlag = useCallback(() => {
    if (!canEditQuestion()) return;
    const current = progressRef.current;
    const updated = current.flagged.includes(currentIndex)
      ? current.flagged.filter((i) => i !== currentIndex) : [...current.flagged, currentIndex];
    setFlagged(updated);
    saveProgress({ ...current, flagged: updated }, true);
  }, [canEditQuestion, currentIndex, saveProgress]);

  const jumpToQuestion = useCallback((index: number) => {
    if (!Number.isInteger(index) || index < 0 || index >= questions.length || finalizingRef.current) return;
    setCurrentIndex(index);
    saveProgress({ ...progressRef.current, index }, false);
  }, [questions.length, saveProgress]);

  const handleReviewBlanks = useCallback(() => {
    const blank = questions.findIndex((_, i) => userAnswers[String(i)] === undefined);
    if (blank < 0) return;
    setConfirmModalOpen(false);
    jumpToQuestion(blank);
    setPaletteOpen(true);
  }, [jumpToQuestion, questions, userAnswers]);

  const handleDownloadPdf = useCallback(async () => {
    if (!user) return;

    // 1. Pro check: Only Pro users (or Admin) can download
    if (!isPro && !isAdmin) {
      setPdfUpgradeModalOpen(true);
      return;
    }

    // 2. Server-side hourly rate limit: 1 download per hour per user (Admin exempt)
    if (!isAdmin) {
      try {
        const res = await fetch('/api/tests/pdf-download-check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            uid: user.uid,
            email: user.email,
            role: (user as { role?: string }).role || 'student',
          }),
        });

        if (res.status === 429) {
          const data = (await res.json()) as { message?: string; remainingMinutes?: number };
          setPdfLimitMessage(
            data.message ||
              `Download limit: Plus members can download 1 PDF per hour. Please wait before downloading another test PDF.`
          );
          return;
        }
      } catch {
        // Fallback to client localStorage check if server API is unavailable
        const storageKey = `boardly_pdf_dl_${user.uid}`;
        const lastStr = localStorage.getItem(storageKey);
        if (lastStr) {
          const lastTime = Number(lastStr);
          const elapsed = Date.now() - lastTime;
          const oneHour = 60 * 60 * 1000;
          if (elapsed < oneHour) {
            const remainingMinutes = Math.ceil((oneHour - elapsed) / (60 * 1000));
            setPdfLimitMessage(
              `Download limit: Plus members can download 1 PDF per hour. Please wait ${remainingMinutes} minute${
                remainingMinutes === 1 ? '' : 's'
              } before downloading another test PDF.`
            );
            return;
          }
        }
        localStorage.setItem(storageKey, String(Date.now()));
      }
    }

    const testTitle = [
      attempt?.subject && attempt.subject !== 'Any' ? attempt.subject : 'Practice Drill',
      attempt?.university && attempt.university !== 'Any' ? `(${attempt.university})` : '',
    ]
      .filter(Boolean)
      .join(' ') || 'Boardly Practice Test';

    setPdfSuccessMessage('Generating test PDF with KaTeX math rendering...');

    try {
      const { exportTestToPdf } = await import('@/utils/testPdfExporter');
      await exportTestToPdf(
        {
          title: testTitle,
          university: attempt?.university || 'General Entrance Drill',
          markingScheme: getUniversityRulesSummary(attempt?.university),
          studentName: user.displayName || 'Candidate',
          studentEmail: user.email || '',
          questions,
        },
        (progressText) => setPdfSuccessMessage(progressText)
      );

      setPdfSuccessMessage('Test PDF downloaded successfully!');
      setTimeout(() => setPdfSuccessMessage(null), 3500);
    } catch (exportErr) {
      console.error('[TestRunnerPage] PDF export failed:', exportErr);
      setPdfLimitMessage('Could not generate PDF. Please try again.');
    }
  }, [user, isPro, isAdmin, attempt, questions]);

  // 5. Keyboard Navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Don't intercept if user is typing in an input
      if (
        document.activeElement?.tagName === 'INPUT' ||
        document.activeElement?.tagName === 'TEXTAREA' ||
        (document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable) ||
        e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.repeat ||
        loading || Boolean(error) || submitting || leaving ||
        paletteOpen || confirmModalOpen || leaveWarningOpen || pdfUpgradeModalOpen || Boolean(pdfLimitMessage)
      ) {
        return;
      }

      const key = e.key.toUpperCase();

      // Options: 1/A (0), 2/B (1), 3/C (2), 4/D (3)
      if (key === '1' || key === 'A') {
        e.preventDefault();
        handleSelectAnswer(0);
      } else if (key === '2' || key === 'B') {
        e.preventDefault();
        handleSelectAnswer(1);
      } else if (key === '3' || key === 'C') {
        e.preventDefault();
        handleSelectAnswer(2);
      } else if (key === '4' || key === 'D') {
        e.preventDefault();
        handleSelectAnswer(3);
      } else if (key === 'F') {
        e.preventDefault();
        handleToggleFlag();
      } else if (key === 'P' || e.key === (isRtl ? 'ArrowRight' : 'ArrowLeft')) {
        e.preventDefault();
        jumpToQuestion(currentIndex - 1);
      } else if (key === 'N' || e.key === (isRtl ? 'ArrowLeft' : 'ArrowRight')) {
        e.preventDefault();
        jumpToQuestion(currentIndex + 1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleSelectAnswer,
    handleToggleFlag,
    currentIndex, jumpToQuestion,
    loading, error, submitting, leaving,
    paletteOpen, confirmModalOpen, leaveWarningOpen, pdfUpgradeModalOpen, pdfLimitMessage,
    isRtl,
  ]);

  if (loading) {
    return (
      <div className="nt-quiz-shell">
        <main className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-4">
          <section
            role="status"
            aria-atomic="true"
            className="w-full max-w-sm rounded-2xl border border-[var(--nt-border)] bg-[var(--nt-surface)] p-6 text-center"
          >
            <Clock aria-hidden="true" className="mx-auto mb-3 h-6 w-6 text-[var(--nt-muted)]" />
            <h1 className="text-lg font-semibold">{LOADING_MESSAGES[loadingStage]}</h1>
            <p className="mt-1 text-sm text-[var(--nt-muted)]">
              {loadingSlow
                ? 'This is taking longer than usual. Keep this tab open while Boardly finishes.'
                : 'Your questions will appear here when the test is ready.'}
            </p>
          </section>
        </main>
      </div>
    );
  }

  if (error || !attempt || questions.length === 0) {
    const isNoQuestions = (!error || error.code === 'NO_QUESTIONS') && attempt && questions.length === 0;
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2rem' }}>
        <ErrorState
          title={isNoQuestions ? t('dashboard.noMcqsForFilter') : t('common.somethingWrong')}
          error={
            isNoQuestions
              ? { message: t('dashboard.noMcqsForFilter') }
              : error
          }
          path={error?.path}
          onRetry={() => setRetryCount((c) => c + 1)}
          onBack={() => navigate('/dashboard/practice', { replace: true })}
          backLabel={t('common.back')}
        />
      </div>
    );
  }

  const currentQ = questions[currentIndex] || questions[0];
  const examChipLabel =
    attempt.university && attempt.university !== 'Any'
      ? attempt.university.replace(/\s*\(.*?\)\s*/g, '').trim().toUpperCase()
      : attempt.subject && attempt.subject !== 'Any'
      ? formatSubjectName(attempt.subject)
      : 'SAT';

  const formatTimerText = (secs: number | null) => {
    if (secs === null) return '00:00';
    const safe = Math.max(0, Math.floor(secs));
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = safe % 60;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const isTimerUrgent =
    attempt.timed && secondsRemaining !== null && secondsRemaining > 0 && secondsRemaining < 300;

  const matchedUniRow =
    attempt.university && attempt.university !== 'Any'
      ? d1Unis.find(
          (u) =>
            u.name.toLowerCase() === attempt.university!.toLowerCase() ||
            u.slug.toLowerCase() === attempt.university!.toLowerCase() ||
            u.id.toLowerCase() === attempt.university!.toLowerCase()
        )
      : undefined;

  return (
    <div className="nt-quiz-shell select-none">
      {/* 1–4. CENTERED MAIN COLUMN (max-w 760px, fits 100dvh with no scrolling) */}
      <main className="nt-quiz-main">
        {/* 1. TOP BAR: round "SAT" chip (red text), timer chip, PDF icon button, close icon button */}
        <header className="nt-topbar">
          <div className="nt-chip nt-chip--exam inline-flex min-w-0 items-center gap-2" title={examChipLabel}>
            {matchedUniRow && (
              <UniversityLogoBox
                name={matchedUniRow.name}
                logoUrl={matchedUniRow.logo_url}
                size="xs"
                eager
              />
            )}
            <span className="min-w-0 truncate">{examChipLabel}</span>
          </div>

          <div className="nt-topbar-right">
            {attempt.timed && secondsRemaining !== null && (
              <div
                className={`nt-chip nt-chip--timer ${
                  isTimerUrgent ? 'nt-chip--timer-urgent' : ''
                }`}
                aria-label={t('test.timeLeft')}
              >
                <Clock size={14} className="text-[#d71921] shrink-0" />
                <span className="nt-doto min-w-[5ch] whitespace-nowrap text-center tabular-nums ltr-nums">{formatTimerText(secondsRemaining)}</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label={t('test.paletteTitle')}
              aria-haspopup="dialog"
              aria-expanded={paletteOpen}
              className="nt-chip nt-chip--icon motion-safe:active:scale-95"
            >
              <LayoutGrid size={16} />
            </button>

            <button
              type="button"
              onClick={handleDownloadPdf}
              title="PDF"
              aria-label="PDF"
              className="nt-chip nt-chip--icon"
            >
              <Download size={16} />
            </button>

            <button
              type="button"
              disabled={submitting || leaving}
              onClick={() => {
                setLeaveError(null);
                setLeaveWarningOpen(true);
              }}
              title={t('test.exitTest')}
              aria-label={t('test.exitTest')}
              className="nt-chip nt-chip--icon"
            >
              <X size={17} />
            </button>
          </div>
        </header>

        {/* 2–4. PROGRESS + QUESTION CARD + 4 OPTIONS GRID (+ Desktop Side Panel >=1024px) */}
        <div className="nt-quiz-body-grid">
          <div className="nt-quiz-question-col">
            <QuestionCard
              question={currentQ}
              index={currentIndex}
              total={questions.length}
              selectedAnswer={userAnswers[String(currentIndex)]}
              isFlagged={flagged.includes(currentIndex)}
              onSelectAnswer={handleSelectAnswer}
              onClearAnswer={handleClearAnswer}
              onToggleFlag={handleToggleFlag}
              userAnswersMap={userAnswers}
              onSelectIndex={jumpToQuestion}
              university={attempt.university || undefined}
              isPro={isPro || isAdmin}
              onDownloadPdf={handleDownloadPdf}
            />
          </div>

          <DesktopQuestionSidePanel
            totalQuestions={questions.length}
            currentIndex={currentIndex}
            answeredIndices={
              new Set(
                Object.keys(userAnswers)
                  .map((k) => Number(k))
                  .filter((n) => Number.isFinite(n))
              )
            }
            flaggedIndices={new Set(flagged)}
            onSelectIndex={jumpToQuestion}
            timerText={
              attempt.timed && secondsRemaining !== null
                ? formatTimerText(secondsRemaining)
                : null
            }
            isTimerUrgent={Boolean(isTimerUrgent)}
          />
        </div>
      </main>

      {/* 5. BOTTOM DOCK: pinned, frosted-glass bar */}
      <footer className="nt-bottom-dock">
        <div className="nt-bottom-dock-inner">
          <button
            type="button"
            disabled={currentIndex === 0}
            onClick={() => jumpToQuestion(currentIndex - 1)}
            aria-label={t('test.previous')}
            title={t('test.previous')}
            className="nt-btn-prev"
          >
            <ChevronLeft size={18} className="rtl-mirror" />
          </button>

          <div className="nt-dock-right">
            <button
              type="button"
              disabled={currentIndex >= questions.length - 1}
              onClick={() => jumpToQuestion(currentIndex + 1)}
              className="nt-btn-next"
            >
              <span>{t('test.next')}</span>
              <ChevronRight size={16} className="rtl-mirror" />
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmModalOpen(true)}
              className="nt-btn-submit"
            >
              <span>{submitting ? t('common.submitting') : t('test.submitTest')}</span>
              {submitting && <ButtonLineLoader />}
            </button>
          </div>
        </div>
      </footer>

      {/* Slide-over Palette */}
      <QuestionPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        totalQuestions={questions.length}
        currentIndex={currentIndex}
        userAnswers={userAnswers}
        flagged={flagged}
        onSelectIndex={jumpToQuestion}
      />

      {/* Submit Confirmation Modal */}
      <ConfirmSubmitModal
        open={confirmModalOpen}
        onClose={() => setConfirmModalOpen(false)}
        onConfirm={handleFinalSubmit}
        onReviewBlanks={handleReviewBlanks}
        submitting={submitting}
        totalQuestions={questions.length}
        answeredCount={Object.keys(userAnswers).length}
        flaggedCount={flagged.length}
        secondsRemaining={secondsRemaining}
      />

      {/* Success Notification Toast */}
      {pdfSuccessMessage && (
        <div className="fixed bottom-6 end-6 z-50 flex items-center gap-2.5 px-4 py-3 rounded-2xl floating-blur backdrop-blur-lg border border-[var(--border)] text-[var(--text)] text-xs font-semibold shadow-2xl animate-in slide-in-from-bottom duration-200">
          <Check size={16} className="text-[var(--success)] shrink-0" />
          <span>{pdfSuccessMessage}</span>
        </div>
      )}

      {/* Hourly Rate Limit Modal */}
      {pdfLimitMessage && (
        <div className="fixed inset-0 z-50 overlay-blur bg-[var(--overlay-scrim)] backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-2xl text-[var(--text)] animate-in zoom-in-95 duration-150">
            <div className="w-10 h-10 rounded-full bg-[var(--warning-bg)] border border-[var(--warning-border)] text-[var(--warning)] flex items-center justify-center">
              <AlertCircle size={20} />
            </div>
            <div className="text-start">
              <h3 className="font-heading font-bold text-base text-[var(--text)]">
                {t('settings.usageLimits')}
              </h3>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed mt-1.5">
                {pdfLimitMessage}
              </p>
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setPdfLimitMessage(null)}
                className="btn-red px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              >
                {t('common.ok')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pro Locked State / Upgrade Modal */}
      {pdfUpgradeModalOpen && (
        <div
          className="fixed inset-0 z-50 overlay-blur bg-[var(--overlay-scrim)] backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setPdfUpgradeModalOpen(false)}
        >
          <div
            className="max-w-md w-full animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <BoardlyAd
              variant="popup"
              accent="indigo-blue"
              illustrationId="boy-books"
              chip="Boardly Plus"
              headline={t('plans.upgradeToPro')}
              description={t('plans.unlimitedPractice')}
              ctaLabel={t('plans.upgradeToPro')}
              onAction={() => {
                setPdfUpgradeModalOpen(false);
                navigate('/dashboard/plans');
              }}
              secondaryAction={{
                label: t('common.close'),
                onClick: () => setPdfUpgradeModalOpen(false),
              }}
              onDismiss={() => setPdfUpgradeModalOpen(false)}
              dismissible
              infoText={t('settings.plansBillingSub')}
            />
          </div>
        </div>
      )}

      {/* ── LEAVE-TEST MIDWAY WARNING POPUP ── */}
      {leaveWarningOpen && (
        <div className="fixed inset-0 z-[100] overlay-blur bg-[var(--overlay-scrim)] backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl sm:rounded-3xl max-w-md w-full p-6 space-y-5 shadow-2xl text-[var(--text)] animate-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-[var(--warning-bg)] border border-[var(--warning-border)] text-[var(--warning)] flex items-center justify-center shrink-0">
                <AlertCircle size={20} />
              </div>
              <div className="text-start">
                <h3 className="font-heading font-bold text-base sm:text-lg text-[var(--text)]">
                  {t('test.exitConfirmTitle')}
                </h3>
              </div>
            </div>

            <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed text-start">
              {t('test.attemptExitCounts')}
            </p>

            {leaveError && <p role="alert" className="text-sm text-[var(--text)]">{leaveError}</p>}
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={leaving}
                onClick={() => setLeaveWarningOpen(false)}
                className="btn-outline px-4 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
              >
                {t('test.stayInTest')}
              </button>
              <button
                type="button"
                disabled={leaving || submitting}
                onClick={() => void handleConfirmedExit()}
                className="btn-red px-5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
              >
                {leaving ? t('common.loading') : t('test.leaveNow')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
