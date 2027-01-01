import { usePKTDate, getPKTDateKey } from '@/hooks/usePKTDate';
import { fetchCombinedPracticePool, drawCombinedPractice } from '@/services/combinedPracticeDraw';
import type { PracticeSource } from '@/utils/combinedPractice';
import greetingOwl from './greeting-owl.png?inline';
import { AnswerSplit } from '@/components/test/AnswerSplit';
import { KobanIcon } from '@/components/koban/KobanIcon';
import { mockBooklet } from '@/components/test/mockBooklet';
import { QuickReview } from '@/components/dashboard/StudyReview';
import { remember, type Run } from '@/utils/studyReview';
import { getUniversityPapers, namedPaperFilter, resolveUniversityPaper, type UniversityPaper } from '@/constants/universityTracks';
import { requireCompletePractice } from '@/utils/practiceSampler';
import { accessiblePracticeCount } from '@/utils/linkedPracticeBanks';
import { drawUniversityPaper } from '@/services/universityPaperDraw';
import '@/styles/testWorkspace.css';
import './studyHome.css';
import { MockRegistrationNudge } from '@/components/grand-line/MockRegistration';
import { recordProfileLevelAnswers } from '@/services/profileLevelService';
import { useState, useEffect, useMemo, useCallback, useRef, memo } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { useUserProfile } from '@/hooks/useUserProfile';
import { useLanguage } from '@/contexts/LanguageContext';
import { useWallet } from '@/hooks/useWallet';
import { usePlansConfig } from '@/hooks/usePlansConfig';
import { useBodyScrollLock, safetyCleanupScrollLocks } from '@/utils/scrollLock';
import {
  X,
  Clock,
  ChevronLeft,
  ChevronRight,
  Flag,
  Grid3X3,
  Award,
  Bookmark,
} from 'lucide-react';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { useAuth } from '@/contexts/AuthContext';
import { formatPlanLabel } from '@/lib/planTier';
import { dashboardGreeting, dashboardStreakSummary } from '@/utils/studentDashboardState';
import { getDailyTestLimitForPlan } from '@/constants/limits';
import {
  startTestSessionWithLimit,
  fetchDailyUsageFromServer,
  getLocalDailyTestsUsed,
  DailyTestLimitError,
} from '@/services/testLimits';
import { sanitizeStudentDisplayName } from '@/utils/privacy';
import {
  fetchUniversities,
  getInitialCachedUniversities,
  fetchUniversityTopics,
  verifyMcqAnswers,
  submitMcqReport,
  getUniversityTestSpec,
  computeD1CockpitStats,
  saveD1UniversityAttempt,
  saveD1AbandonedUniversityAttempt,
  type D1WeakChapterItem,
} from '@/services/universityMcqService';
import {
  addDaysToKey,
  subscribeUserStreak,
  type StreakSnapshot,
} from '@/services/boardlyStreakService';
import {
  type D1UniversityRow,
} from '@/constants/d1Universities';
import { MathText } from '@/components/ui/MathText';
import { createPracticeMentorHandoff } from '@/components/ai/practiceMentorHandoff';
import { repairSplitOrGarbledMcqOptions } from '@/lib/math';
import { ButtonLineLoader } from '@/components/ui/LineLoader';
import { PdfDownloadButton } from '@/components/drill/PdfDownloadButton';
import type { AttemptQuestion } from '@/types/index';
import { AdSlot } from '@/components/AdSlot';
import { AD_SLOTS } from '@/config/ads';
import { DesktopQuestionSidePanel } from '@/components/test/DesktopQuestionSidePanel';
import { ConfigureTestSheet } from '@/components/test/ConfigureTestSheet';
import {
  clearUniversityResume, getUniversityResumeStorage, readUniversityResume,
  universityQuestionForRunner, writeUniversityResume, type RunningUniversityQuestion,
} from '@/components/test/universityRunnerResume';
import { findUniversityCriteria } from '@/constants/universityCriteria';
import {
  CHOICE_LETTERS, gradeUniversityQuestions, parseChoice, readRunnerClock,
} from '@/components/test/configureTestHelpers';
import {
  UniversityLogoBox,
  rememberUniversityLogoUrls,
} from '@/components/ui/UniversityLogoBox';
import {
  CountUpNumber,
  DashboardIcon,
} from '@/components/dashboard/home/DashboardIcons';
import { DashboardCoPilot } from '@/components/dashboard/home/DashboardCoPilot';
import { UniversityBanksCarousel } from '@/components/dashboard/home/UniversityBanksCarousel';

function formatAttemptDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(Number(seconds || 0)));
  if (safe < 60) return safe > 0 ? `${safe}s` : '—';
  const mins = Math.max(1, Math.round(safe / 60));
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
  }
  return `${mins}m`;
}

function formatShortAttemptDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

const PKTMidnightCountdown = memo(function PKTMidnightCountdown() {
  const [timeToMidnight, setTimeToMidnight] = useState('');

  useEffect(() => {
    function updateCountdown() {
      const now = new Date();
      const pktOffset = 5 * 60;
      const localOffset = now.getTimezoneOffset();
      const pktNow = new Date(now.getTime() + (pktOffset + localOffset) * 60 * 1000);

      const midnight = new Date(pktNow);
      midnight.setHours(24, 0, 0, 0);

      const diffMs = midnight.getTime() - pktNow.getTime();
      const hrs = Math.floor(diffMs / (1000 * 60 * 60));
      const mins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));

      setTimeToMidnight(`${hrs}h ${mins}m`);
    }

    updateCountdown();
    const interval = setInterval(updateCountdown, 30000);
    return () => clearInterval(interval);
  }, []);

  return <>{timeToMidnight || '24h 0m'}</>;
});

/**
 * Formats seconds as h:mm:ss (e.g. 3:00:00, not 180:00).
 */
function formatDurationClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getDisplayedOptions(q: RunningUniversityQuestion) {
  return repairSplitOrGarbledMcqOptions([q.option_a, q.option_b, q.option_c, q.option_d]);
}

function mapD1McqToAttemptQuestion(q: RunningUniversityQuestion): AttemptQuestion {
  return {
    id: q.id,
    q: q.question,
    options: getDisplayedOptions(q),
    subject: q.subject || 'General',
    chapter: q.topic || 'General',
    difficulty: q.difficulty || 'medium',
  };
}

export function OverviewPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const isOverviewRouteActive =
    location.pathname === '/dashboard' ||
    location.pathname === '/dashboard/' ||
    location.pathname === '/menu' ||
    location.pathname === '/dashboard/menu';
  const { user, profile, loading: profileLoading } = useUserProfile();
  const { authStatus, isGuest, user: authenticatedUser } = useAuth();
  const { t, formatNumber } = useLanguage();
  const { kobanBalance, balanceLoaded, inventoryLoaded, walletError } = useWallet();
  const effectivePlan = useEffectivePlan();
  const { config: plansConfig, loading: plansLoading } = usePlansConfig();
  const planTier = effectivePlan.plan;

  // Safety cleanup on mount to remove any leftover scroll lock on body/html
  useEffect(() => {
    safetyCleanupScrollLocks();
  }, []);

  // ── Toast State ──
  const [toastMsg, setToastMsg] = useState('');
  const [toastVisible, setToastVisible] = useState(false);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToastMsg(message);
    setToastVisible(true);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastVisible(false);
      toastTimerRef.current = null;
    }, 2200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // ── Live Streak Subscription (real Firestore streak + today completion) ──
  const streakUid = user?.uid && !isGuest ? user.uid : null;
  const [accountStreak, setAccountStreak] = useState<{ uid: string; snapshot: StreakSnapshot } | null>(null);
  useEffect(() => {
    if (!streakUid) return;
    return subscribeUserStreak(streakUid, (snapshot) => setAccountStreak({ uid: streakUid, snapshot }));
  }, [streakUid]);
  const streakSummary = dashboardStreakSummary(
    accountStreak?.uid === streakUid ? accountStreak?.snapshot ?? null : null,
    addDaysToKey
  );
  const streakLabel = streakSummary.count !== null
    ? `${streakSummary.count} ${streakSummary.count === 1 ? 'day' : 'days'}`
    : isGuest ? 'Sign in to start'
    : streakSummary.unavailable ? 'Unavailable' : 'Checking streak…';

  // ── Universities State ──
  const initialCachedUnis = useMemo(() => {
    const cached = getInitialCachedUniversities();
    return cached
      ? [...cached].sort((a, b) => (a.sort_order ?? 999) - (b.sort_order ?? 999))
      : null;
  }, []);
  const [universities, setUniversities] = useState<D1UniversityRow[]>(
    () => initialCachedUnis ?? []
  );
  const [loadingUniversities, setLoadingUniversities] = useState<boolean>(
    () => !initialCachedUnis || initialCachedUnis.length === 0
  );
  const [universitiesError, setUniversitiesError] = useState<string | null>(null);

  const universityRequestId = useRef(0);
  const hasUniversityRows = useRef(Boolean(initialCachedUnis?.length));
  const loadUniversitiesFromD1 = useCallback(async (background = false, forceRefresh = false) => {
    const requestId = ++universityRequestId.current;
    if (!background) {
      setLoadingUniversities(true);
    }
    setUniversitiesError(null);
    try {
      const rows = await fetchUniversities(forceRefresh);
      if (requestId !== universityRequestId.current) return;
      if (Array.isArray(rows)) {
        const sorted = [...rows].sort((a, b) => (a.sort_order ?? 999) - (b.sort_order ?? 999));
        hasUniversityRows.current = sorted.length > 0;
        setUniversities(sorted);
      } else if (!background) {
        hasUniversityRows.current = false;
        setUniversities([]);
      }
    } catch (err: any) {
      if (requestId === universityRequestId.current && (!background || !hasUniversityRows.current)) {
        const rawMsg = String(err?.message || '');
        const cleanMsg = /d1|cloudflare|worker|firestore|firebase|database/i.test(rawMsg)
          ? 'Unable to load universities right now. Please try again.'
          : rawMsg || 'Unable to load universities right now. Please try again.';
        setUniversitiesError(cleanMsg);
      }
    } finally {
      if (requestId === universityRequestId.current) setLoadingUniversities(false);
    }
  }, []);

  const invalidateUniversityRequest = useCallback(() => { universityRequestId.current++; }, []);
  useEffect(() => {
    void loadUniversitiesFromD1(Boolean(initialCachedUnis && initialCachedUnis.length > 0));
    return invalidateUniversityRequest;
  }, [loadUniversitiesFromD1, initialCachedUnis, invalidateUniversityRequest]);

  useEffect(() => {
    const handleUnisUpdated = () => {
      void loadUniversitiesFromD1(true, true);
    };
    window.addEventListener('boardly-universities-updated', handleUnisUpdated);
    return () => window.removeEventListener('boardly-universities-updated', handleUnisUpdated);
  }, [loadUniversitiesFromD1]);

  // ── Cockpit Stats (Questions Solved, Weak Chapters, Recent Attempts) ──
  const [statsVersion, setStatsVersion] = useState(0);

  useEffect(() => {
    const handleAttemptsUpdated = () => setStatsVersion((v) => v + 1);
    window.addEventListener('boardly-d1-attempts-updated', handleAttemptsUpdated);
    window.addEventListener('boardly-streak-updated', handleAttemptsUpdated);
    return () => {
      window.removeEventListener('boardly-d1-attempts-updated', handleAttemptsUpdated);
      window.removeEventListener('boardly-streak-updated', handleAttemptsUpdated);
    };
  }, []);

  const usageDateKey = usePKTDate();
  const d1Stats = useMemo(
    () => computeD1CockpitStats(user?.uid, universities),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user?.uid, universities, statsVersion, usageDateKey]
  );

  const [serverTestsStarted, setServerTestsStarted] = useState(0);

  useEffect(() => {
    setServerTestsStarted(0);
    if (!user?.uid) {
      setServerTestsStarted(0);
      return;
    }
    let cancelled = false;
    fetchDailyUsageFromServer(user.uid)
      .then((usage) => {
        if (!cancelled && usage?.dateKey === usageDateKey && typeof usage.testsStarted === 'number') {
          setServerTestsStarted(usage.testsStarted);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user?.uid, statsVersion, usageDateKey]);

  const dailyTestLimit = getDailyTestLimitForPlan(planTier);
  const effectiveTodayTests = Math.max(
    serverTestsStarted,
    getLocalDailyTestsUsed(user?.uid)
  );
  const testsRemainingCount = effectivePlan.isSuperAdmin
    ? dailyTestLimit
    : Math.max(0, dailyTestLimit - effectiveTodayTests);

  const rawDisplayName = (
    profile?.display_name ||
    profile?.displayName ||
    profile?.realName ||
    profile?.name ||
    user?.displayName ||
    ''
  ).trim();
  const cleanFullName =
    rawDisplayName && rawDisplayName.toLowerCase() !== 'student'
      ? sanitizeStudentDisplayName(rawDisplayName, profile?.shortId || user?.uid)
      : profile?.username
      ? `@${profile.username}`
      : '';
  const firstName =
    cleanFullName && cleanFullName.toLowerCase() !== 'student'
      ? cleanFullName.split(' ')[0] || ''
      : '';

  const planDisplay = {
    label: formatPlanLabel(planTier, { freeLabel: 'Boardly Free', isGuest }),
    color: planTier === 'max' ? 'var(--accent-text)'
      : planTier === 'plus' ? 'var(--db-amb)'
      : planTier === 'pro' ? 'var(--db-red)' : 'var(--db-ink)',
  };
  const planLabel = isGuest || effectivePlan.planLoaded ? planDisplay.label
    : effectivePlan.status === 'error' ? 'Plan unavailable' : 'Checking plan…';
  const creditLabel = isGuest ? 'Sign in for AI credits'
    : effectivePlan.status === 'error' && !effectivePlan.planLoaded ? 'Monthly allowance unavailable'
    : plansLoading || !effectivePlan.planLoaded ? 'Checking monthly allowance…'
    : `${formatNumber(plansConfig[planTier].aiCreditsPerMonth)} AI credits/month`;

  // ── Active University Full-Screen Test Runner State ──
  const [initialPaperId, setInitialPaperId] = useState('');
  const [review, setReview] = useState<{run:Run,saved:boolean} | null>(null);
  const [sessionPaper, setSessionPaper] = useState<UniversityPaper | null>(null);
  const [activeUni, setActiveUni] = useState<D1UniversityRow | null>(null);
  const [uniTopicsTree, setUniTopicsTree] = useState<
    Array<{ subject: string; total: number; topics: Array<{ topic: string; count: number }> }>
  >([]);
  const [practicePool, setPracticePool] = useState<PracticeSource[]>([]);
  const [sessionSourceIds, setSessionSourceIds] = useState<string[]>([]);
  const [loadingTopics, setLoadingTopics] = useState(false);
  const [topicsError, setTopicsError] = useState(false);
  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [selectedTopic, setSelectedTopic] = useState<string>('all');

  // Test Runner State
  const [testStage, setTestStage] = useState<'overview' | 'loading' | 'running' | 'results'>('overview');
  const [testMcqs, setTestMcqs] = useState<RunningUniversityQuestion[]>([]);
  const [loadingMcqs, setLoadingMcqs] = useState(false);
  const requestVersion = useRef(0);
  const topicsVersion = useRef(0);
  const sessionClock = useRef({ startedAt: 0, deadline: 0 });
  const submittingRef = useRef(false);
  const activeSession = useRef<{ id: string; uid: string } | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, 'A' | 'B' | 'C' | 'D'>>({});
  const [flaggedMap, setFlaggedMap] = useState<Record<string, boolean>>({});
  const [mobilePaletteOpen, setMobilePaletteOpen] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [submittingTest, setSubmittingTest] = useState(false);
  const [verifiedMap, setVerifiedMap] = useState<
    Record<string, { correctAnswer: string; explanation: string }>
  >({});
  const [testResultSummary, setTestResultSummary] = useState<{
    totalQuestions: number;
    answeredCount: number;
    correctCount: number;
    wrongCount: number;
    ungradedCount: number;
    score: number;
    maxScore: number;
    accuracy: number;
  } | null>(null);
  const [reportNotice, setReportNotice] = useState<string | null>(null);

  useEffect(() => {
    const uid = user?.uid;
    if (!uid || !isOverviewRouteActive || activeUni || testStage !== 'overview' || !universities.length) return;
    const storage = getUniversityResumeStorage();
    const saved = storage ? readUniversityResume(storage, uid, Date.now()) : null;
    if (!saved) return;
    const bank = universities.find((uni) => uni.id === saved.universityId);
    if (!bank) return;
    // Resume the existing attempt; don't call the limit endpoint or restart the clock.
    activeSession.current = { id: saved.attemptId, uid };
    sessionClock.current = { startedAt: saved.startedAt, deadline: saved.deadline };
    setActiveUni(bank);
    setSessionPaper(saved.paperId ? resolveUniversityPaper(bank, saved.paperId) : null);
    setSessionSourceIds(saved.linkedSourceIds ?? []);
    setTestMcqs(saved.questions);
    setSelectedSubject(saved.subject);
    setSelectedTopic(saved.topic);
    setCurrentIndex(saved.index);
    setAnswers(saved.answers);
    setFlaggedMap(saved.flags);
    setSessionNotice(saved.notice);
    setRemainingSeconds(readRunnerClock(saved.startedAt, saved.deadline, Date.now()).remaining);
    setTestStage('running');
  }, [user?.uid, isOverviewRouteActive, activeUni, testStage, universities]);

  useEffect(() => {
    const session = activeSession.current;
    const storage = getUniversityResumeStorage();
    const { startedAt, deadline } = sessionClock.current;
    if (!storage || !activeUni || testStage !== 'running' || !session ||
        session.uid !== user?.uid || !testMcqs.length || !deadline) return;
    writeUniversityResume(storage, {
      uid: session.uid, attemptId: session.id, universityId: activeUni.id, paperId: sessionPaper?.id, linkedSourceIds: sessionSourceIds,
      subject: selectedSubject, topic: selectedTopic, startedAt, deadline, questions: testMcqs,
      answers, flags: flaggedMap, index: currentIndex, notice: sessionNotice,
    });
  }, [activeUni, testStage, user?.uid, testMcqs, selectedSubject, selectedTopic, answers, flaggedMap, currentIndex, sessionNotice, sessionPaper, sessionSourceIds]);


  // Close non-running test setup popup if user navigates away while OverviewPage stays in KeepAlive
  useEffect(() => {
    if (!isOverviewRouteActive && activeUni && testStage !== 'running') {
      requestVersion.current++;
      setLoadingMcqs(false);
      setActiveUni(null);
    }
  }, [isOverviewRouteActive, activeUni, testStage]);

  // Lock body scroll ONLY while the full-screen test popup is actually open and active
  const isTestPopupOpen = Boolean(activeUni && isOverviewRouteActive);
  useBodyScrollLock(isTestPopupOpen, 'overview-test-popup');

  useEffect(() => {
    if (typeof document === 'undefined' || !document.body) return;
    if (isTestPopupOpen) {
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
  }, [isTestPopupOpen]);

  // Intercept Browser Back and beforeunload while a test is actively running
  useEffect(() => {
    if (!activeUni || testStage !== 'running') return;

    window.history.pushState({ boardlyFullTestRunner: true }, '');

    const onPopState = () => {
      // Keep runner open and show exit confirmation instead of silently abandoning
      window.history.pushState({ boardlyFullTestRunner: true }, '');
      setConfirmSubmitOpen(false);
      setMobilePaletteOpen(false);
      setConfirmExitOpen(true);
    };

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [activeUni, testStage]);

  const handleRequestCloseRunner = useCallback(() => {
    if (submittingRef.current) return;
    if (testStage === 'running') {
      setConfirmExitOpen(true);
      return;
    }
    requestVersion.current++;
    setLoadingMcqs(false);
    setConfirmExitOpen(false);
    setConfirmSubmitOpen(false);
    setMobilePaletteOpen(false);
    setActiveUni(null);
  }, [testStage]);

  useEffect(() => {
    if (!isTestPopupOpen) return;
    const opener = document.activeElement;
    const openingDialog = dialogRef.current;
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) {
        queueMicrotask(() => {
          if (!openingDialog?.isConnected && opener.isConnected) opener.focus({ preventScroll: true });
        });
      }
    };
  }, [isTestPopupOpen]);

  useEffect(() => {
    const shell = dialogRef.current;
    if (!isTestPopupOpen || !shell) return;
    const dialog = shell.querySelector<HTMLElement>('[data-active-test-dialog]') ?? shell;
    const tabbable = () => Array.from(dialog.querySelectorAll<HTMLElement>(
      'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]',
    )).filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0);
    const focusFirst = () => (tabbable()[0] ?? dialog).focus({ preventScroll: true });
    if (!dialog.contains(document.activeElement)) focusFirst();

    const containFocus = (event: FocusEvent) => {
      if (event.target instanceof Node && !dialog.contains(event.target)) focusFirst();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (confirmExitOpen) setConfirmExitOpen(false);
        else if (confirmSubmitOpen) setConfirmSubmitOpen(false);
        else if (mobilePaletteOpen) setMobilePaletteOpen(false);
        else handleRequestCloseRunner();
        return;
      }
      const typing = event.target instanceof Element &&
        Boolean(event.target.closest('input,textarea,select,[contenteditable="true"]'));
      if (testStage === 'running' && !typing && !event.altKey && !event.ctrlKey &&
          !event.metaKey && !event.shiftKey && !event.repeat && !confirmExitOpen && !confirmSubmitOpen &&
          !submittingRef.current && Date.now() < sessionClock.current.deadline) {
        if (event.key.toLowerCase() === 'g') {
          event.preventDefault();
          setMobilePaletteOpen((open) => !open);
          return;
        }
        if (!mobilePaletteOpen) {
          const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
          const option = /^[1-4]$/.test(event.key) ? CHOICE_LETTERS[Number(event.key) - 1] : undefined;
          if (direction && !(event.target instanceof Element && event.target.closest('[role="radiogroup"]'))) {
            event.preventDefault();
            setCurrentIndex((index) => Math.max(0, Math.min(testMcqs.length - 1, index + direction)));
            return;
          }
          const question = testMcqs[currentIndex];
          if (option && question) {
            event.preventDefault();
            setAnswers((previous) => ({ ...previous, [question.id]: option }));
            return;
          }
        }
      }
      if (event.key === 'Tab') {
        const controls = tabbable();
        const first = controls[0];
        const last = controls.at(-1);
        if (!first || !last || (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
          event.preventDefault();
          (event.shiftKey ? last ?? dialog : first ?? dialog).focus();
        }
      }
    };

    document.addEventListener('focusin', containFocus);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('focusin', containFocus);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isTestPopupOpen, testStage, confirmExitOpen, confirmSubmitOpen, mobilePaletteOpen, handleRequestCloseRunner, currentIndex, testMcqs]);

  const handleConfirmAbandonTest = useCallback(() => {
    if (submittingRef.current || testStage !== 'running' || !activeUni) return;
    const session = activeSession.current;
    // Detach the already-counted session before navigating or a queued timer can submit it.
    activeSession.current = null;
    const storage = getUniversityResumeStorage();
    if (storage && session?.uid === user?.uid && session?.uid) clearUniversityResume(storage, session.uid);
    sessionClock.current = { startedAt: sessionClock.current.startedAt, deadline: 0 };
    if (session && session.uid === user?.uid) {
      const startedAt = sessionClock.current.startedAt;
      try {
        saveD1AbandonedUniversityAttempt(session.uid, {
          id: session.id,
          status: 'abandoned',
          universityId: activeUni.id,
          universityName: activeUni.name,
          universitySlug: activeUni.slug,
          subject: selectedSubject !== 'all' ? selectedSubject : 'All Subjects',
          topic: selectedTopic !== 'all' ? selectedTopic : 'All Topics',
          totalQuestions: testMcqs.length,
          durationSeconds: Math.max(0, Math.floor((Date.now() - startedAt) / 1000)),
          createdAt: new Date(startedAt).toISOString(),
        });
        showToast(t('test.attemptLeftUnsubmitted'));
      } catch {
        showToast(t('test.attemptExitLocalSaveFailed'));
      }
    }
    setConfirmExitOpen(false);
    setConfirmSubmitOpen(false);
    setMobilePaletteOpen(false);
    setAnswers({});
    setTestMcqs([]);
    setActiveUni(null);
    setTestStage('overview');
  }, [activeUni, selectedSubject, selectedTopic, showToast, t, testMcqs.length, testStage, user?.uid]);

  const loadUniversityTopics = useCallback(async (uni: D1UniversityRow, force = false) => {
    setTestError(null);
    setUniTopicsTree([]);
    setPracticePool([]);
    setTopicsError(false);
    setLoadingTopics(true);
    const version = ++topicsVersion.current;
    try {
      const res = await fetchUniversityTopics(uni.id);
      if (res.storageComplete === false || (uni.mcq_count > 0 && !res.subjects.some(s => s.total > 0))) throw new Error("Question inventory unavailable");
      const hasOfficialPapers = getUniversityPapers(uni).length > 0;
      const pool = hasOfficialPapers ? [] : await fetchCombinedPracticePool(uni, res.subjects, universities, force);
      if (!hasOfficialPapers && accessiblePracticeCount(uni) > uni.mcq_count && pool.length < 2) {
        throw new Error('Linked question inventory unavailable.');
      }
      if (version === topicsVersion.current) { setUniTopicsTree(res.subjects); setPracticePool(pool); }
    } catch {
      if (version === topicsVersion.current) setTopicsError(true);
    } finally {
      if (version === topicsVersion.current) setLoadingTopics(false);
    }
  }, [universities]);

  const openUniversityBubble = useCallback(
    async (uni: D1UniversityRow, prefillSubject?: string, prefillTopic?: string, paperId = '') => {
      if (!uni || (Number(uni.mcq_count || 0) <= 0 && Number(uni.is_live || 0) <= 0)) return;
      setActiveUni(uni);
      setInitialPaperId(resolveUniversityPaper(uni, paperId)?.id === paperId ? paperId : '');
      setSessionPaper(null);
      setSessionSourceIds([]);
      activeSession.current = null;
      setSelectedSubject(prefillSubject || 'all');
      setSelectedTopic(prefillTopic || 'all');
      setTestStage('overview');
      setTestError(null);
      setTestMcqs([]);
      setAnswers({});
      setFlaggedMap({});
      setMobilePaletteOpen(false);
      setConfirmSubmitOpen(false);
      setConfirmExitOpen(false);
      setTestResultSummary(null);
      requestVersion.current++;
      setLoadingMcqs(false);
      await loadUniversityTopics(uni);
    },
    [loadUniversityTopics]
  );

  const deepLinkOpened = useRef('');
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const bankId = params.get('mockBank');
    if (!isOverviewRouteActive || activeUni || activeSession.current || !bankId || deepLinkOpened.current === location.key) return;
    const uni = universities.find(({ id, slug }) => bankId === id || bankId === slug);
    if (!uni || Number(uni.mcq_count || 0) <= 0) return;
    deepLinkOpened.current = location.key;
    void openUniversityBubble(uni, 'all', 'all', params.get('paper') ?? '');
  }, [activeUni, isOverviewRouteActive, location.key, location.search, openUniversityBubble, universities]);

  const startUniversityD1Test = useCallback(
    async (
      uni: D1UniversityRow,
      subjectFilter: string,
      topicFilter: string,
      customDurationMinutes?: number,
      paperId?: string, booklet = '', expectedQuestions = 0
    ) => {
      if (!uni || (Number(uni.mcq_count || 0) <= 0 && Number(uni.is_live || 0) <= 0)) return;
      if (!effectivePlan.isSuperAdmin && effectiveTodayTests >= dailyTestLimit) {
        setTestError(
          new DailyTestLimitError(effectiveTodayTests, dailyTestLimit, planTier).message
        );
        return;
      }

      const spec = getUniversityTestSpec(uni);
      const criteria = findUniversityCriteria(uni);
      const paper = resolveUniversityPaper(uni, paperId);
      const useCombined = !getUniversityPapers(uni).length && practicePool.length > 1 && practicePool[0].bank.id === uni.id;
      const allowNativeMixed = !getUniversityPapers(uni).length && !namedPaperFilter(subjectFilter) && !namedPaperFilter(topicFilter);
      if (!paper && !allowNativeMixed && (getUniversityPapers(uni).length || !namedPaperFilter(subjectFilter))) {
        setTestError('Choose an entry-test stream or an available subject first.');
        return;
      }
      const version = ++requestVersion.current;
      const effectiveDurationMinutes =
        typeof customDurationMinutes === 'number' &&
        Number.isFinite(customDurationMinutes) &&
        customDurationMinutes >= 1
          ? Math.round(customDurationMinutes)
          : paper?.minutes ?? criteria?.durationMinutes ?? spec.durationMinutes;
      setLoadingMcqs(true);
      setTestError(null);
      setSubmitError(null);
      setRemainingSeconds(effectiveDurationMinutes * 60);
      setElapsedSeconds(0);
      setTestStage('loading');
      try {
        const list = await mockBooklet(user?.uid, uni.id, JSON.stringify(paper), paper ? booklet : '',
          async () => requireCompletePractice(await (useCombined
            ? drawCombinedPractice(practicePool, { subject: subjectFilter, topic: topicFilter })
            : drawUniversityPaper(uni.id, paper, { subject: subjectFilter, topic: topicFilter, allowNativeMixed, inventory: uniTopicsTree })), expectedQuestions));
        if (version !== requestVersion.current) return;
        requireCompletePractice(list, expectedQuestions);
        if (list.length === 0) {
          setTestError('No questions found for the selected filter in this university.');
          setTestStage('overview');
          return;
        }

        // Count only sessions that can actually start with questions.
        if (user?.uid) {
          const limitRes = await startTestSessionWithLimit({
            uid: user.uid,
            userEmail: user.email,
            planTier,
            isSuperAdmin: effectivePlan.isSuperAdmin,
            skipAttemptDocWrite: true,
            attemptPayload: {
              mode: 'university_d1',
              universityId: uni.id,
              subject: subjectFilter,
              topic: topicFilter,
            },
          });
          if (typeof limitRes.testsStarted === 'number' && limitRes.dateKey === getPKTDateKey()) {
            setServerTestsStarted(limitRes.testsStarted);
          }
          if (version !== requestVersion.current) return;
          activeSession.current = { id: limitRes.attemptId, uid: user.uid };
        }
        const expected = paper?.sections.reduce((sum, item) => sum + (item.count ?? 0), 0) ?? 0;
        setSessionPaper(paper);
        setSessionSourceIds(useCombined ? practicePool.slice(1).map(source=>source.bank.id) : []);
        setSessionNotice(useCombined ? 'Combined practice from compatible linked banks. Not an official university mock paper.' : !namedPaperFilter(subjectFilter) && expected > list.length
          ? `Shortened practice: the ${paper?.label ?? 'selected'} bank supplied ${list.length} of ${expected} pattern questions. No other subjects were added.`
          : null);
        setTestMcqs(list.map(universityQuestionForRunner));
        setCurrentIndex(0);
        setAnswers({});
        setFlaggedMap({});
        setVerifiedMap({});
        setTestResultSummary(null);
        const startedAt = Date.now();
        sessionClock.current = { startedAt, deadline: startedAt + effectiveDurationMinutes * 60_000 };
        setRemainingSeconds(effectiveDurationMinutes * 60);
        setElapsedSeconds(0);
        setTestStage('running');
      } catch (err: any) {
        if (version !== requestVersion.current) return;
        if (
          err instanceof DailyTestLimitError ||
          err?.code === 'DAILY_TESTS_LIMIT_EXCEEDED'
        ) {
          setServerTestsStarted(dailyTestLimit);
          setTestError(
            err?.message ||
              new DailyTestLimitError(dailyTestLimit, dailyTestLimit, planTier).message
          );
          setTestStage('overview');
          return;
        }
        const rawMsg = String(err?.message || '');
        const cleanMsg = /d1|cloudflare|worker|firestore|firebase|database/i.test(rawMsg)
          ? 'Failed to load test questions. Please try again.'
          : rawMsg || 'Failed to load test questions. Please try again.';
        setTestError(cleanMsg);
        setTestStage('overview');
      } finally {
        if (version === requestVersion.current) setLoadingMcqs(false);
      }
    },
    [dailyTestLimit, effectiveTodayTests, effectivePlan.isSuperAdmin, planTier, user?.email, user?.uid, practicePool, uniTopicsTree]
  );

  const submitUniversityD1Test = useCallback(async () => {
    if (!activeUni || testMcqs.length === 0 || submittingRef.current || sessionClock.current.deadline === 0) return;
    submittingRef.current = true;
    setSubmitError(null);
    const { elapsed } = readRunnerClock(sessionClock.current.startedAt, sessionClock.current.deadline, Date.now());
    setElapsedSeconds(elapsed);
    setConfirmExitOpen(false);
    setConfirmSubmitOpen(false);
    setMobilePaletteOpen(false);
    setSubmittingTest(true);
    try {
      const spec = getUniversityTestSpec(activeUni);
      const criteria = findUniversityCriteria(activeUni);
      const qIds = testMcqs.map((q) => q.id);
      let verified: Awaited<ReturnType<typeof verifyMcqAnswers>>;
      try {
        verified = await verifyMcqAnswers(qIds);
      } catch {
        setSubmitError('Could not reach the answer key service. Your answers are still here. Please try submitting again.');
        return;
      }

      const {
        answeredCount, correctCount, wrongCount, score, maxScore, accuracy, gradableCount,
        ungradedCount, topicBreakdown, verifiedMap: nextVerifiedMap,
      } = gradeUniversityQuestions(testMcqs, answers, verified, criteria, spec, sessionPaper);

      if (gradableCount > 0) saveD1UniversityAttempt(user?.uid, {
        universityId: activeUni.id,
        universityName: activeUni.name,
        universitySlug: activeUni.slug,
        subject: selectedSubject !== 'all' ? selectedSubject : 'All Subjects',
        topic: selectedTopic !== 'all' ? selectedTopic : 'All Topics',
        totalQuestions: testMcqs.length,
        answeredCount,
        correctCount,
        wrongCount,
        score,
        maxScore,
        accuracy,
        durationSeconds: Math.max(1, elapsed),
        markingLabel: criteria?.negativeMarking ?? spec.markingLabel,
        topicBreakdown,
      }, { attemptId: activeSession.current?.id || String(sessionClock.current.startedAt),
        answeredIds: testMcqs.filter(q => Boolean(answers[q.id]) && Boolean(nextVerifiedMap[q.id])).map(q => q.id),
        startedAt: sessionClock.current.startedAt });

      if (gradableCount > 0) {
        void recordProfileLevelAnswers(user?.uid, 'university', testMcqs.flatMap(({id}) => {
          const picked = answers[id];
          return picked ? [{ id, picked }] : [];
        }));
      }

      const storage = getUniversityResumeStorage();
      if (storage && user?.uid) clearUniversityResume(storage, user.uid);
      const run: Run = {
        id: 'university:' + (activeSession.current?.id || sessionClock.current.startedAt),
        exam: activeUni.name, time: Date.now(), seconds: elapsed,
        items: testMcqs.flatMap(q => {
          const key = nextVerifiedMap[q.id];
          const correct = parseChoice(key?.correctAnswer);
          if (!correct) return [];
          return [{id:'u:'+q.id, topic:[q.subject,q.topic].filter(Boolean).join(' · '),
            question:q.question,options:getDisplayedOptions(q),correct:CHOICE_LETTERS.indexOf(correct),
            picked:answers[q.id] ? CHOICE_LETTERS.indexOf(answers[q.id]) : -1,why:key.explanation || ''}];
        }),
      };
      setReview({run, saved:remember(user?.uid,run)});
      setVerifiedMap(nextVerifiedMap);
      setTestResultSummary({
        totalQuestions: testMcqs.length,
        answeredCount,
        correctCount,
        wrongCount,
        ungradedCount,
        score,
        maxScore,
        accuracy,
      });
      setTestStage('results');
    } finally {
      submittingRef.current = false;
      setSubmittingTest(false);
    }
  }, [activeUni, answers, selectedSubject, selectedTopic, sessionPaper, testMcqs, user?.uid]);

  const submitLatestRef = useRef(submitUniversityD1Test);
  useEffect(() => {
    submitLatestRef.current = submitUniversityD1Test;
  }, [submitUniversityD1Test]);

  // Count against a fixed deadline: rerenders, answer changes and hidden tabs do not add time.
  useEffect(() => {
    if (testStage !== 'running') return;
    let autoSubmitted = false;
    const updateClock = () => {
      const { startedAt, deadline } = sessionClock.current;
      const { remaining } = readRunnerClock(startedAt, deadline, Date.now());
      setRemainingSeconds(remaining);
      if (remaining === 0 && !autoSubmitted) {
        autoSubmitted = true;
        if (!submittingRef.current) void submitLatestRef.current();
      }
    };
    const timer = window.setInterval(updateClock, 250);
    document.addEventListener('visibilitychange', updateClock);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', updateClock);
    };
  }, [testStage]);

  const openPractice = useCallback(() => navigate('/dashboard/practice'), [navigate]);

  const handleDrillWeakChapter = useCallback(
    (item: D1WeakChapterItem) => {
      const uni = universities.find(
        (u) => u.id === item.universityId || u.slug.toLowerCase() === item.universitySlug.toLowerCase()
      );
      if (!item.isUniversityLive || !uni || Number(uni.mcq_count || 0) <= 0) {
        openPractice();
        return;
      }
      // Let the student review length, topic and marking before using a test.
      void openUniversityBubble(uni, item.subject, item.topic);
    },
    [openPractice, openUniversityBubble, universities]
  );

  const handleRetakeFromRecent = useCallback(
    async (universityId: string, universityName: string, subject?: string, topic?: string) => {
      showToast(`Opening ${universityName}`);
      const uni = universities.find((u) => u.id === universityId);
      if (!uni || Number(uni.mcq_count || 0) <= 0) return;
      await openUniversityBubble(
        uni,
        subject && subject !== 'All Subjects' ? subject : 'all',
        topic && topic !== 'All Topics' ? topic : 'all'
      );
    },
    [openUniversityBubble, showToast, universities]
  );

  const handleStartUniversityFromCard = useCallback(
    (uni: D1UniversityRow) => {
      void openUniversityBubble(uni);
    },
    [openUniversityBubble]
  );

  const handleReportCurrentMcq = async (mcq: RunningUniversityQuestion) => {
    try {
      await submitMcqReport({
        mcq_id: mcq.id,
        university_id: mcq.university_id,
        reason: 'Flagged during university test',
        reported_by: user?.uid || 'student',
      });
      setReportNotice('Question reported for review.');
      setTimeout(() => setReportNotice(null), 3000);
    } catch {
      setReportNotice('Could not send this report. Please try again.');
      setTimeout(() => setReportNotice(null), 2500);
    }
  };

  // Lazy-loaded PDF download handler for the Question Paper (on the test screen)
  const handleDownloadQuestionPaperPdf = useCallback(
    async (onProgress: (p: any) => void, signal?: AbortSignal) => {
      if (!activeUni || testMcqs.length === 0) return;
      const spec = getUniversityTestSpec(activeUni);
      const { exportTestToPdf } = await import('@/utils/testPdfExporter');
      const mappedQuestions: AttemptQuestion[] = testMcqs.map((q) => mapD1McqToAttemptQuestion(q));
      const { deadline, startedAt } = sessionClock.current;
      const durationMinutes = deadline > startedAt && startedAt > 0 ? (deadline - startedAt) / 60_000 : undefined;
      await exportTestToPdf({
        title: `${activeUni.name} Practice Test`,
        university: activeUni.name,
        markingScheme: sessionPaper?.sections.every(({ marks }) => marks !== undefined)
          ? [...new Set(sessionPaper.sections.map(({ marks, penalty }) => `+${marks} / ${penalty ? -penalty : 0}`))].join(' · ')
          : findUniversityCriteria(activeUni)?.negativeMarking ?? spec.markingLabel,
        includeAnswerKey: false,
        durationMinutes,
        studentName: cleanFullName,
        studentEmail: user?.email || undefined,
        questions: mappedQuestions,
        signal,
        onProgress,
      });
    },
    [activeUni, cleanFullName, sessionPaper, testMcqs, user?.email]
  );

  // Lazy-loaded PDF download handler for Answers + Score (on the results screen)
  const handleDownloadResultsPdf = useCallback(
    async (onProgress: (p: any) => void, signal?: AbortSignal) => {
      if (!activeUni || !testResultSummary || testMcqs.length === 0) return;
      const { exportDrillResultToPdf } = await import('@/utils/testPdfExporter');
      const gradedQuestions = testMcqs.map((q, position) => {
        const ver = verifiedMap[q.id];
        const correct = parseChoice(ver?.correctAnswer);
        const chosen = answers[q.id];
        return {
          id: q.id,
          position,
          question: q.question,
          options: getDisplayedOptions(q),
          correctIndex: correct ? CHOICE_LETTERS.indexOf(correct) : undefined,
          selectedIndex: chosen ? CHOICE_LETTERS.indexOf(chosen) : null,
          isCorrect: Boolean(chosen && chosen === correct),
          explanation: ver?.explanation || '',
        };
      });

      await exportDrillResultToPdf({
        testTitle: `${activeUni.name} Entry Test Result`,
        subject: selectedSubject !== 'all' ? selectedSubject : activeUni.name,
        studentName: cleanFullName,
        date: new Date().toLocaleDateString('en-US', {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        }),
        score: testResultSummary.score,
        maxScore: testResultSummary.maxScore,
        totalQuestions: testResultSummary.totalQuestions,
        percentage: testResultSummary.maxScore > 0
          ? Math.round(testResultSummary.score / testResultSummary.maxScore * 100)
          : 0,
        timeTakenSeconds: Math.max(1, elapsedSeconds),
        gradedQuestions,
        signal,
        onProgress,
      });
    },
    [activeUni, answers, cleanFullName, elapsedSeconds, selectedSubject, testMcqs, testResultSummary, verifiedMap]
  );

  const retryUniversities = useCallback(() => {
    void loadUniversitiesFromD1(false, true);
  }, [loadUniversitiesFromD1]);

  const liveUniversities = useMemo(
    () =>
      universities.filter(
        (u) => Number(u.mcq_count || 0) > 0 || Number(u.is_live || 0) > 0
      ),
    [universities]
  );

  useEffect(() => {
    rememberUniversityLogoUrls(liveUniversities);
  }, [liveUniversities]);

  const visibleWeakChapters = useMemo(
    () => d1Stats.weakChapters.slice(0, 5),
    [d1Stats.weakChapters]
  );

  const visibleRecentAttempts = useMemo(
    () => d1Stats.recentAttempts.slice(0, 5),
    [d1Stats.recentAttempts]
  );

  const recentSummary = useMemo(() => {
    const all = d1Stats.recentAttempts;
    const scored = all.filter((item) => item.status !== 'abandoned');
    const correct = scored.reduce((sum, item) => sum + (Number(item.correctCount) || 0), 0);
    const answeredAndGraded = scored.reduce((sum, item) =>
      sum + (Number(item.correctCount) || 0) + (Number(item.wrongCount) || 0), 0);
    const avgAccuracy = answeredAndGraded > 0 ? `${Math.round(correct * 100 / answeredAndGraded)}%` : '—';
    const scores = scored.filter((item) => item.maxScore > 0 && Number.isFinite(item.score))
      .map((item) => Math.round(item.score * 100 / item.maxScore));
    const best = scores.length ? `${Math.max(...scores)}%` : '—';
    return { tests: all.length, accuracy: avgAccuracy, top: best };
  }, [d1Stats.recentAttempts]);

  const answeredCount = useMemo(() => Object.keys(answers).length, [answers]);
  const flaggedCount = useMemo(
    () => Object.values(flaggedMap).filter(Boolean).length,
    [flaggedMap]
  );
  const unansweredCount = Math.max(0, testMcqs.length - answeredCount);
  const currentMcq = testMcqs[currentIndex];
  const recommendedReviewQuestion = testStage === 'results'
    ? testMcqs.find((q) => {
        const correct = parseChoice(verifiedMap[q.id]?.correctAnswer);
        return correct && answers[q.id] !== correct && q.subject.trim() && q.topic.trim() &&
          !/^(all|all topics|general)$/i.test(q.topic.trim());
      })
    : undefined;


  const [greetingHour, setGreetingHour] = useState(() => new Date().getHours());
  useEffect(() => {
    const refreshHour = () => setGreetingHour(new Date().getHours());
    const timer = window.setInterval(refreshHour, 60_000);
    document.addEventListener('visibilitychange', refreshHour);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshHour);
    };
  }, []);
  const greetingHeading = dashboardGreeting(greetingHour, firstName, profileLoading, true);

  return (
    <div data-student-page="dashboard" className="db-root">
      {!isTestPopupOpen && <MockRegistrationNudge />}
      <div className="db-wrap study-home">
        <header className="study-welcome">
          <div className="bodi-greeting">
            <img src={greetingOwl} width={56} height={56} alt="" />
            <div className="study-greeting-copy">
              <h1 className="db-h1">{greetingHeading ?? 'Welcome'}</h1>
              <p>Ready to practice today?</p>
            </div>
          </div>
          <div className="db-chs" role="navigation" aria-label="Quick shortcuts">
            <button
              type="button"
              className="db-ch"
              onClick={() => navigate('/dashboard/ai')}
            >
              <DashboardIcon name="ai" size={16} />
              <span>AI Mentors</span>
            </button>

            <button
              type="button"
              className="db-ch"
              onClick={() => navigate('/dashboard/plan')}
              aria-label="Koban balance"
            >
              <KobanIcon size={20} decorative />
              <span className="tabular-nums">
                {inventoryLoaded && balanceLoaded && !walletError && kobanBalance !== null
                  ? formatNumber(kobanBalance)
                  : '—'}
              </span>
            </button>
          </div>
        </header>

        <DashboardCoPilot
          weakChapters={visibleWeakChapters}
          questionsSolved={d1Stats.questionsSolved}
          viewerUid={isGuest ? null : authenticatedUser?.uid}
          viewerReady={authStatus !== 'loading' && (authStatus === 'unauthenticated' || Boolean(authenticatedUser?.uid) || isGuest)}
          onPractice={openPractice}
          onPracticeTopic={handleDrillWeakChapter}
        />

        {/* 5. University Test Banks (Hero Carousel) */}
        <UniversityBanksCarousel
          universities={liveUniversities}
          loading={loadingUniversities}
          error={universitiesError}
          onRetry={retryUniversities}
          onStartTest={handleStartUniversityFromCard}
        />

        <div className="study-progress">
          <h2>Study progress</h2>
          <section className="db-g2" aria-label="Your stats">
            <div className="db-c">
              <span className="db-lb">Questions solved</span>
              <div>
                <div className="db-big db-d">
                  <CountUpNumber value={d1Stats.questionsSolved} />
                </div>
                <span className="db-ds">University test banks</span>
              </div>
            </div>

            <button
              type="button"
              className="db-c"
              onClick={() => navigate('/dashboard/streaks')}
              aria-label={`Study streak: ${streakLabel}. Open streak page`}
            >
              <span className="db-lb">
                Study streak
                <DashboardIcon name="streak" size={16} />
              </span>
              <div style={{ width: '100%' }}>
                <div className="db-val">{streakLabel}</div>
                <div className="db-wk" aria-hidden="true">
                  {streakSummary.segments.map((segClass, idx) => (
                    <i key={idx} className={segClass} />
                  ))}
                </div>
              </div>
            </button>

            <div className="db-c">
              <span className="db-lb">Tests left today</span>
              <div>
                <div className="db-val">
                  {`${testsRemainingCount}/${dailyTestLimit}`}
                </div>
                <span className="db-ds">
                  Resets in <PKTMidnightCountdown />
                </span>
              </div>
            </div>

            <button
              type="button"
              className="db-c"
              onClick={() => navigate('/dashboard/plans')}
              aria-label={`Your plan: ${planLabel}, ${creditLabel}. Manage plan`}
            >
              <span className="db-lb">Your plan</span>
              <div>
                <div className="db-val" style={{ color: planDisplay.color }}>
                  {planLabel}
                </div>
                <span className="db-ds">{creditLabel}</span>
              </div>
            </button>
          </section>
        </div>

        <AdSlot
          slotId={AD_SLOTS.mcq_hub}
          instanceKey="dashboard-overview"
          wrapperClassName="mt-4"
        />

        {/* 7. Weak Chapters */}
        <div className="study-insights">
          <div className="study-review">
            <section aria-label="Weak chapters">
              <div className="db-sh">
                <h2>Weak chapters</h2>
                <span>
                  {visibleWeakChapters.length > 0
                    ? `01–${String(visibleWeakChapters.length).padStart(2, '0')}`
                    : '00'}
                </span>
              </div>

              {visibleWeakChapters.length === 0 ? (
                <div className="db-empty">
                  <b>No weak chapters flagged yet</b>
                  <p style={{ margin: 0 }}>
                    Complete a university practice test and topics under 80% accuracy will show here.
                  </p>
                </div>
              ) : (
                visibleWeakChapters.map((item, idx) => {
                  const pct = Math.max(0, Math.min(100, Math.round(Number(item.accuracy || 0))));
                  return (
                    <div key={item.id} className="db-wr">
                      <span className="db-ix db-d">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="db-m">
                        <b>{item.topic}</b>
                        <small>
                          {item.universityName} · {item.subject} · {item.answered} · {pct}%
                        </small>
                      </div>
                      <span className="db-pbar" aria-label={`${pct}% accuracy`}>
                        {pct > 0 && (
                          <span
                            className="db-pbar-fill"
                            style={{ width: `${pct}%` }}
                            aria-hidden="true"
                          />
                        )}
                      </span>
                      <button
                        type="button"
                        className="db-rd"
                        aria-label={`Practice ${item.topic}`}
                        onClick={() => void handleDrillWeakChapter(item)}
                      >
                        <DashboardIcon name="arrow" size={20} />
                      </button>
                    </div>
                  );
                })
              )}
            </section>

            {/* 8. Recent Attempts */}
            <section aria-label="Recent attempts">
              <div className="db-sh">
                <h2>Recent attempts</h2>
              </div>

              <div className="db-mini">
                <div>
                  <small>TESTS</small>
                  <b>{recentSummary.tests}</b>
                </div>
                <div>
                  <small>ACCURACY</small>
                  <b>{recentSummary.accuracy}</b>
                </div>
                <div>
                  <small>BEST SCORE</small>
                  <b>{recentSummary.top}</b>
                </div>
              </div>

              {visibleRecentAttempts.length === 0 ? (
                <div className="db-empty">
                  <b>No practice attempts yet</b>
                  <p style={{ margin: 0 }}>
                    Start any university test bank above to track your scores and accuracy here.
                  </p>
                </div>
              ) : (
                <div>
                  {visibleRecentAttempts.map((att) => {
                    const pct = att.status === 'abandoned' || !(att.maxScore > 0)
                      ? '—' : `${Math.round(att.score * 100 / att.maxScore)}%`;
                    return (
                      <button
                        key={att.id}
                        type="button"
                        className="db-at db-at-btn"
                        onClick={() =>
                          void handleRetakeFromRecent(
                            att.universityId,
                            att.universityName,
                            att.subject,
                            att.topic
                          )
                        }
                        aria-label={`Retry ${att.universityName} ${att.subject}`}
                      >
                        <span className="db-ring">{pct}</span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <span className="db-rt">RETRY</span>
                          <b style={{ marginTop: 4 }}>
                            {att.universityName}{' '}
                            <small style={{ display: 'inline' }}>· {att.subject}</small>
                          </b>
                          <div className="db-cps">
                            <span>
                              {att.status === 'abandoned'
                                ? t('test.attemptIncomplete')
                                : `${att.correctCount}/${att.totalQuestions} Correct`}
                            </span>
                            <span>{formatAttemptDuration(att.durationSeconds)}</span>
                            <span>{formatShortAttemptDate(att.createdAt)}</span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>

      {/* 10. Toast */}
      <div
        className={`db-toast${toastVisible ? ' db-on' : ''}`}
        role="status"
        aria-live="polite"
      >
        {toastMsg}
      </div>

      {/* ── FULL-SCREEN UNIVERSITY TEST RUNNER (Apple × Nothing OS 100dvh layout) ── */}
      {isTestPopupOpen &&
        activeUni &&
        typeof document !== 'undefined' &&
        document.body &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] nt-quiz-shell nt-workspace select-none"
            style={{ position: 'fixed', inset: 0, height: '100dvh', maxHeight: '100dvh', zIndex: 9999 }}
            data-fullscreen-modal="true"
            ref={dialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={`${activeUni.name} Test Runner`}
          >
          {testStage === 'running' || testStage === 'loading' ? (
            <>
              {/* 1–4. CENTERED MAIN COLUMN (max-w 760px, fits 100dvh with no scrolling) */}
              <div className="nt-quiz-main">
                {/* 1. TOP BAR: round "SAT" chip (red text), timer chip, PDF icon button, close icon button */}
                <header className="nt-topbar">
                  <div className="nt-chip nt-chip--exam inline-flex items-center gap-2" title={activeUni.name}>
                    <UniversityLogoBox
                      name={activeUni.name}
                      logoUrl={activeUni.logo_url}
                      size="xs"
                      eager
                    />
                    <span>
                      {activeUni.name.replace(/\s*\(.*?\)\s*/g, '').trim() || activeUni.name}
                    </span>
                  </div>

                  <div className="nt-topbar-right">
                    <div
                      className={`nt-chip nt-chip--timer ${
                        remainingSeconds > 0 && remainingSeconds < 300
                          ? 'nt-chip--timer-urgent'
                          : ''
                      }`}
                      aria-label="Time remaining"
                    >
                      <Clock size={14} className="text-[#6C4DFF] shrink-0" />
                      <span className="nt-doto">{formatDurationClock(remainingSeconds)}</span>
                    </div>

                    {testStage === 'running' && testMcqs.length > 0 && (
                      <PdfDownloadButton
                        onDownload={handleDownloadQuestionPaperPdf}
                        iconOnly
                        iconLabel="PDF"
                        className="nt-chip--pdf"
                        title="Download Test PDF"
                      />
                    )}

                    <button
                      type="button"
                      onClick={handleRequestCloseRunner}
                      aria-label="Close test runner"
                      title="Close test"
                      className="nt-chip nt-chip--icon"
                    >
                      <span className="boardly-close-word" aria-hidden="true">Exit</span>
                    </button>
                  </div>
                </header>

                {/* STAGE B: SKELETON WHILE QUESTIONS LOAD */}
                {(testStage === 'loading' || (loadingMcqs && testStage !== 'running')) && (
                  <div
                    className="flex-1 min-h-0 flex flex-col gap-3"
                    aria-busy="true"
                    aria-label="Loading test questions"
                  >
                    <div className="nt-progress">
                      <div className="nt-progress-row">
                        <span role="status" className="text-sm font-semibold">Loading questions… Your timer starts when the first question appears.</span>
                      </div>
                      <div className="h-3 w-full rounded-full skeleton-shimmer" />
                    </div>
                    <div className="nt-qcard space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="h-7 w-40 rounded-full skeleton-shimmer" />
                        <div className="h-7 w-20 rounded-full skeleton-shimmer" />
                      </div>
                      <div className="space-y-2 pt-1">
                        <div className="h-4 w-full rounded-md skeleton-shimmer" />
                        <div className="h-4 w-5/6 rounded-md skeleton-shimmer" />
                        <div className="h-4 w-2/3 rounded-md skeleton-shimmer" />
                      </div>
                    </div>
                    <div className="nt-options-grid">
                      {[0, 1, 2, 3].map((idx) => (
                        <div key={idx} className="nt-option-card">
                          <div className="w-8 h-8 rounded-full skeleton-shimmer shrink-0" />
                          <div className="h-4 flex-1 rounded-md skeleton-shimmer" />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* STAGE C: RUNNING TEST QUESTION & OPTIONS (Apple × Nothing OS + Desktop Side Panel) */}
                {testStage === 'running' && sessionNotice && (
                  <p className="text-xs text-[var(--text-muted)] px-2" role="status">{sessionNotice}</p>
                )}
                {testStage === 'running' && submitError && (
                  <p className="text-sm text-[var(--text)] px-2" role="alert">{submitError}</p>
                )}
                {testStage === 'running' && currentMcq && (
                  <div className="nt-quiz-body-grid">
                    <div className="nt-quiz-question-col">
                    {/* 2. PROGRESS: large question number on left, "Answered X/Y" on right, 2-row dot strip below */}
                    <section className="nt-progress" aria-label="Test progress">
                      <div className="nt-progress-row">
                        <span className="nt-progress-qnum nt-doto ltr-nums">
                          {currentIndex + 1} / {testMcqs.length}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="nt-progress-answered">
                            {t('test.answered')} <span className="ltr-nums">{answeredCount}/{testMcqs.length}</span>
                          </span>
                          <button
                            type="button"
                            className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl border border-[var(--nt-border)] text-[var(--text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] lg:hidden"
                            aria-label={t('test.paletteTitle')}
                            aria-haspopup="dialog"
                            onClick={() => setMobilePaletteOpen(true)}
                          >
                            <Grid3X3 size={17} />
                          </button>
                        </div>
                      </div>

                      <progress className="nt-completion" value={answeredCount} max={testMcqs.length} aria-label={t('test.answered')} />
                    </section>

                    {/* 3. QUESTION CARD: rounded 28px card with subject tag pill, Flag pill button, and question text */}
                    <section className="nt-qcard" aria-label={`Question ${currentIndex + 1}`}>
                      <div className="nt-qcard-header">
                        <span
                          className="nt-subject-pill"
                          title={`${currentMcq.subject} · ${currentMcq.topic}`}
                        >
                          {currentMcq.subject}
                          {currentMcq.topic ? ` · ${currentMcq.topic}` : ''}
                        </span>

                        <button
                          type="button"
                          onClick={() =>
                            setFlaggedMap((prev) => ({
                              ...prev,
                              [currentMcq.id]: !prev[currentMcq.id],
                            }))
                          }
                          aria-pressed={Boolean(flaggedMap[currentMcq.id])}
                          className={`nt-flag-pill ${
                            flaggedMap[currentMcq.id] ? 'nt-flag-pill--active' : ''
                          }`}
                        >
                          <Bookmark
                            size={12}
                            fill={flaggedMap[currentMcq.id] ? 'currentColor' : 'none'}
                          />
                          <span>{flaggedMap[currentMcq.id] ? t('test.flagged') : t('test.flag')}</span>
                        </button>
                      </div>

                      <div className="nt-qcard-stem select-text">
                        <MathText text={currentMcq.question} block />
                      </div>
                    </section>

                    {/* 4. OPTIONS: A–D rounded 22px cards, resizing to fit remaining space (4 rows mobile, 2x2 >=700px) */}
                    {(() => {
                      const cleanOpts = getDisplayedOptions(currentMcq);
                      const selectOption = (letter: typeof CHOICE_LETTERS[number]) => {
                        if (submittingRef.current || Date.now() >= sessionClock.current.deadline) return;
                        setAnswers((prev) => ({ ...prev, [currentMcq.id]: letter }));
                      };
                      const optionPairs = [
                        ['A', cleanOpts[0]],
                        ['B', cleanOpts[1]],
                        ['C', cleanOpts[2]],
                        ['D', cleanOpts[3]],
                      ] as const;

                      return (
                        <div
                          className="nt-options-grid"
                          role="radiogroup"
                          aria-label={`Question ${currentIndex + 1} options`}
                          onKeyDown={(event) => {
                            const step = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1
                              : ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 0;
                            if (!step || !(event.target instanceof HTMLButtonElement)) return;
                            const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
                            const current = options.indexOf(event.target);
                            if (current === -1) return;
                            event.preventDefault();
                            const next = (current + step + options.length) % options.length;
                            selectOption(CHOICE_LETTERS[next]);
                            options[next]?.focus();
                          }}
                        >
                          {optionPairs.map(([letter, optText]) => {
                            const selected = answers[currentMcq.id] === letter;
                            return (
                              <button
                                key={letter}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                disabled={submittingTest || remainingSeconds === 0}
                                tabIndex={selected || (!answers[currentMcq.id] && letter === 'A') ? 0 : -1}
                                onClick={() => selectOption(letter)}
                                className={`nt-option-card ${
                                  selected ? 'nt-option-card--selected' : ''
                                }`}
                              >
                                <span className="nt-option-badge">{letter}</span>
                                <span className="nt-option-text select-text">
                                  <MathText text={optText} />
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      );
                    })()}
                    </div>

                    <DesktopQuestionSidePanel
                      totalQuestions={testMcqs.length}
                      currentIndex={currentIndex}
                      answeredIndices={
                        new Set(
                          testMcqs
                            .map((q, idx) => (answers[q.id] ? idx : -1))
                            .filter((idx) => idx >= 0)
                        )
                      }
                      flaggedIndices={
                        new Set(
                          testMcqs
                            .map((q, idx) => (flaggedMap[q.id] ? idx : -1))
                            .filter((idx) => idx >= 0)
                        )
                      }
                      onSelectIndex={(idx) => setCurrentIndex(idx)}
                      timerText={formatDurationClock(remainingSeconds)}
                      isTimerUrgent={remainingSeconds > 0 && remainingSeconds < 300}
                    />
                  </div>
                )}
              </div>

              {/* 5. BOTTOM DOCK: pinned, frosted-glass bar with square Previous icon button, Next button, and red Finish & Submit button */}
              {testStage === 'running' && testMcqs.length > 0 && (
                <footer className="nt-bottom-dock">
                  <div className="nt-bottom-dock-inner">
                    <button
                      type="button"
                      disabled={currentIndex === 0}
                      onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                      aria-label={t('test.previous')}
                      title={t('test.previous')}
                      className="nt-btn-prev"
                    >
                      <ChevronLeft size={18} />
                    </button>

                    <span className="hidden sm:block text-[11px] text-[var(--text-muted)]">
                      ← → Navigate · 1–4 Answer · G Grid
                    </span>

                    <div className="nt-dock-right">
                      <button
                        type="button"
                        disabled={submittingTest}
                        onClick={() => setConfirmSubmitOpen(true)}
                        className="nt-btn-submit"
                      >
                        <span>{submittingTest ? t('common.submitting') : t('test.finishTest')}</span>
                        {submittingTest && <ButtonLineLoader />}
                      </button>

                      <button
                        type="button"
                        disabled={currentIndex >= testMcqs.length - 1}
                        onClick={() =>
                          setCurrentIndex((i) => Math.min(testMcqs.length - 1, i + 1))
                        }
                        className="nt-btn-next"
                      >
                        <span>{t('test.next')}</span>
                        <ChevronRight size={16} />
                      </button>
                    </div>
                  </div>
                </footer>
              )}
            </>
          ) : testStage === 'overview' ? (
            /* STAGE A: REDESIGNED CONFIGURE TEST SHEET / DESKTOP MODAL */
            <ConfigureTestSheet
              key={`${activeUni.id}:${initialPaperId}`}
              initialPaperId={initialPaperId}
              university={activeUni}
              topicsTree={uniTopicsTree}
              practicePool={practicePool}
              loadingTopics={loadingTopics}
              topicsError={topicsError}
              onRetryTopics={() => void loadUniversityTopics(activeUni, true)}
              selectedSubject={selectedSubject}
              selectedTopic={selectedTopic}
              onSelectSubject={setSelectedSubject}
              onSelectTopic={setSelectedTopic}
              onStartTest={(durationMinutes, paperId, booklet, expectedQuestions) =>
                void startUniversityD1Test(
                  activeUni,
                  selectedSubject,
                  selectedTopic,
                  durationMinutes,
                  paperId, booklet, expectedQuestions
                )
              }
              onClose={handleRequestCloseRunner}
              loadingMcqs={loadingMcqs}
              testError={testError}
              t={t}
              formatNumber={formatNumber}
            />
          ) : (
            /* RESULTS STAGE */
            <>
              <header
                className="shrink-0 w-full border-b border-[var(--nt-border)] bg-[var(--nt-surface)] px-3 sm:px-5 flex items-center justify-between gap-2"
                style={{
                  paddingTop: 'max(8px, env(safe-area-inset-top, 8px))',
                  paddingBottom: '8px',
                  minHeight: '56px',
                }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="nt-chip nt-chip--exam inline-flex items-center gap-2">
                    <UniversityLogoBox
                      name={activeUni.name}
                      logoUrl={activeUni.logo_url}
                      size="xs"
                      eager
                    />
                    <span>
                      {activeUni.name.replace(/\s*\(.*?\)\s*/g, '').trim() || activeUni.name}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleRequestCloseRunner}
                  aria-label="Close test runner"
                  className="nt-chip nt-chip--icon"
                >
                  <span className="boardly-close-word" aria-hidden="true">Exit</span>
                </button>
              </header>

              <div className="flex-1 min-h-0 flex flex-row overflow-hidden">
                <main className="flex-1 min-w-0 overflow-y-auto px-4 py-5 sm:px-6 sm:py-7">
                  <div className="w-full max-w-[960px] mx-auto">
                    {/* STAGE D: TEST RESULTS + PDF DOWNLOAD (ANSWERS + SCORE) */}
                    {testStage === 'results' && testResultSummary && (
                      <div className="space-y-5 pb-8">
                        <div className="exam-summary cockpit-surface-card p-5 sm:p-6 text-center space-y-4">
                          <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-[var(--cockpit-pill-live-bg)] text-[var(--accent)]">
                            <Award size={24} />
                          </div>
                          <div className="space-y-1">
                            <h3 className="text-lg sm:text-2xl font-bold text-[var(--text)]">
                              {activeUni.name} — {t('test.resultsTitle')}
                            </h3>
                            <p className="text-xs sm:text-sm text-[var(--text-muted)]">
                              {testResultSummary.maxScore === 0
                                ? 'No questions could be graded.'
                                : testResultSummary.accuracy >= 80
                                ? t('test.greatJob')
                                : testResultSummary.accuracy >= 50
                                ? t('test.keepPracticing')
                                : t('test.needsWork')}
                            </p>
                          </div>

                          <AnswerSplit
                            correct={testResultSummary.correctCount}
                            wrong={testResultSummary.wrongCount}
                            correctLabel={t('test.correct')}
                            wrongLabel={t('test.incorrect')}
                            format={formatNumber}
                          />
                          <div className="exam-metrics grid grid-cols-3 gap-3 max-w-md mx-auto">
                            <div className="cockpit-subrow p-3">
                              <div className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                                Accuracy on answered questions
                              </div>
                              <div
                                className="text-base sm:text-lg font-bold text-[var(--accent)] tabular-nums ltr-nums"
                                style={{ fontFamily: 'var(--font-heading)' }}
                              >
                                {testResultSummary.correctCount + testResultSummary.wrongCount === 0
                                  ? '—'
                                  : `${formatNumber(Math.round(100 * testResultSummary.correctCount /
                                      (testResultSummary.correctCount + testResultSummary.wrongCount)))}%`}
                              </div>
                            </div>
                            <div className="cockpit-subrow p-3">
                              <div className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                                {t('test.correct')}
                              </div>
                              <div
                                className="text-base sm:text-lg font-bold text-[var(--text)] tabular-nums ltr-nums"
                                style={{ fontFamily: 'var(--font-heading)' }}
                              >
                                {testResultSummary.maxScore === 0 ? '—' : `${formatNumber(testResultSummary.correctCount)}/${formatNumber(testResultSummary.totalQuestions - testResultSummary.ungradedCount)}`}
                              </div>
                            </div>
                            <div className="cockpit-subrow p-3">
                              <div className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                                {t('test.score')}
                              </div>
                              <div
                                className="text-base sm:text-lg font-bold text-[var(--text)] tabular-nums ltr-nums"
                                style={{ fontFamily: 'var(--font-heading)' }}
                              >
                                {testResultSummary.maxScore === 0 ? '—' : `${formatNumber(testResultSummary.score)}/${formatNumber(testResultSummary.maxScore)}`}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-center gap-2.5 flex-wrap pt-2">
                            {testResultSummary.maxScore > 0 && (
                              <PdfDownloadButton
                                onDownload={handleDownloadResultsPdf}
                                label="PDF"
                                variant="primary"
                              />
                            )}
                            {recommendedReviewQuestion && (
                              <button
                                type="button"
                                onClick={() => {
                                  void openUniversityBubble(activeUni, recommendedReviewQuestion.subject, recommendedReviewQuestion.topic);
                                }}
                                className="inline-flex items-center justify-center min-h-[44px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold cockpit-subrow text-[var(--text)] cursor-pointer"
                              >
                                Practice {recommendedReviewQuestion.topic}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setTestStage('overview')}
                              className="inline-flex items-center justify-center min-h-[44px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold cockpit-subrow text-[var(--text)] cursor-pointer"
                            >
                              {t('test.retakeTest')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setActiveUni(null)}
                              className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] cursor-pointer"
                            >
                              {t('test.backToDashboard')}
                            </button>
                          </div>
                        </div>

                        {review && <QuickReview {...review} />}
                        {testResultSummary.ungradedCount > 0 && (
                          <p className="text-sm text-[var(--text-muted)]" role="status">
                            {testResultSummary.ungradedCount} {testResultSummary.ungradedCount === 1 ? 'question was' : 'questions were'} left ungraded because the answer key was unavailable.
                          </p>
                        )}

                        <AdSlot slotId={AD_SLOTS.result_below} wrapperClassName="my-6 sm:my-8" />

                        <div className="space-y-3">
                          {testMcqs.map((q, idx) => {
                            const userAns = answers[q.id];
                            const ver = verifiedMap[q.id];
                            const correctAns = parseChoice(ver?.correctAnswer);
                            const isCorrect = Boolean(correctAns && userAns === correctAns);
                            return (
                              <div
                                key={q.id}
                                className="cockpit-surface-card p-4 sm:p-5 space-y-2.5 text-xs sm:text-sm select-text"
                              >
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <span className="font-bold text-[var(--text)]">
                                    Q{idx + 1}. {q.subject} · {q.topic}
                                  </span>
                                  <span
                                    className={`cockpit-uni-pill ${
                                      isCorrect
                                        ? 'cockpit-uni-pill--live'
                                        : 'cockpit-uni-pill--soon'
                                    }`}
                                  >
                                    {userAns ? `Your Ans: ${userAns}` : 'Unanswered'} · Correct:{' '}
                                    {correctAns ?? 'Answer key unavailable'}
                                  </span>
                                </div>
                                <div className="text-[var(--text)] font-medium">
                                  <MathText text={q.question} block />
                                </div>
                                <ol className="grid gap-2 sm:grid-cols-2">
                                  {getDisplayedOptions(q).map((option, optionIndex) => {
                                    const letter = CHOICE_LETTERS[optionIndex];
                                    return (
                                      <li key={letter} className="cockpit-subrow p-2 text-[var(--text)]">
                                        <strong>{letter}. </strong><MathText text={option} />
                                        {(letter === correctAns || letter === userAns) && (
                                          <div className="mt-1 text-xs font-semibold text-[var(--text-muted)]">
                                            {[letter === correctAns && 'Correct answer', letter === userAns && 'Your answer'].filter(Boolean).join(' · ')}
                                          </div>
                                        )}
                                      </li>
                                    );
                                  })}
                                </ol>
                                {ver?.explanation && (
                                  <div className="text-xs text-[var(--text-muted)] pt-2 border-t border-[var(--border)]">
                                    <MathText text={ver.explanation} block />
                                  </div>
                                )}
                                {!isCorrect && (
                                  <button
                                    type="button"
                                    className="min-h-[44px] px-3 rounded-xl font-semibold cockpit-subrow text-[var(--text)]"
                                    onClick={() => navigate('/dashboard/ai', {
                                      state: createPracticeMentorHandoff({
                                        question: q.question,
                                        choices: getDisplayedOptions(q),
                                        selectedIndex: userAns ? CHOICE_LETTERS.indexOf(userAns) : null,
                                        correctIndex: correctAns ? CHOICE_LETTERS.indexOf(correctAns) : null,
                                        explanation: ver?.explanation,
                                      }),
                                    })}
                                  >
                                    Explain this answer <span className="sr-only">for question {idx + 1}</span>
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </main>
              </div>
            </>
          )}

          {mobilePaletteOpen && !confirmExitOpen && !confirmSubmitOpen && (
            <div
              className="fixed inset-0 z-[120] bg-[var(--overlay-scrim)] backdrop-blur-sm flex items-center justify-center p-4"
              role="dialog"
              tabIndex={-1}
              data-active-test-dialog
              aria-modal="true"
              aria-label={t('test.paletteTitle')}
            >
              <div className="cockpit-surface-card w-full max-w-md max-h-[80dvh] flex flex-col p-4 gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-bold text-[var(--text)]">{t('test.paletteTitle')}</h3>
                  <button
                    type="button"
                    onClick={() => setMobilePaletteOpen(false)}
                    className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl bg-[var(--surface-2)] text-[var(--text)]"
                    aria-label={t('common.close')}
                  >
                    <span className="boardly-close-word" aria-hidden="true">{t('common.close')}</span>
                  </button>
                </div>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(44px,1fr))] gap-2 overflow-y-auto p-1">
                  {testMcqs.map((q, index) => {
                    const isCurrent = currentIndex === index;
                    const isAnswered = Boolean(answers[q.id]);
                    const isFlagged = Boolean(flaggedMap[q.id]);
                    return (
                      <button
                        key={q.id}
                        type="button"
                        aria-current={isCurrent ? 'step' : undefined}
                        aria-label={`Question ${index + 1}${isAnswered ? ', answered' : ''}${isFlagged ? ', flagged' : ''}`}
                        className={`min-h-[44px] rounded-xl border text-sm font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
                          isCurrent ? 'bg-[var(--accent)] text-white border-transparent'
                            : 'bg-[var(--surface-2)] text-[var(--text)] border-[var(--border)]'
                        }`}
                        onClick={() => {
                          setCurrentIndex(index);
                          setMobilePaletteOpen(false);
                        }}
                      >
                        {formatNumber(index + 1)}{isAnswered ? '✓' : ''}{isFlagged ? ' ⚑' : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* CONFIRM FINISH & SUBMIT DIALOG (Shows Unanswered Count) */}
          {confirmSubmitOpen && (
            <div
              className="fixed inset-0 z-[120] bg-[var(--overlay-scrim)] backdrop-blur-sm flex items-center justify-center p-4"
              role="dialog"
              tabIndex={-1}
              data-active-test-dialog
              aria-modal="true"
              aria-label={t('test.confirmSubmitTitle')}
            >
              <div className="cockpit-surface-card w-full max-w-md p-5 sm:p-6 space-y-4 text-start">
                <div className="flex items-start justify-between gap-3">
                  <h4
                    className="text-base sm:text-lg font-bold text-[var(--text)]"
                    style={{ fontFamily: 'var(--font-heading)' }}
                  >
                    {t('test.confirmSubmitTitle')}
                  </h4>
                  <button
                    type="button"
                    onClick={() => setConfirmSubmitOpen(false)}
                    className="w-8 h-8 rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-muted)] cursor-pointer"
                    aria-label={t('common.close')}
                  >
                    <span className="boardly-close-word" aria-hidden="true">{t('common.close')}</span>
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className="cockpit-subrow p-3">
                    <div className="text-[10px] uppercase text-[var(--text-muted)]">{t('test.answered')}</div>
                    <div className="text-base font-bold text-[var(--success)] tabular-nums ltr-nums">
                      {formatNumber(answeredCount)}
                    </div>
                  </div>
                  <div className="cockpit-subrow p-3">
                    <div className="text-[10px] uppercase text-[var(--text-muted)]">{t('test.unanswered')}</div>
                    <div className="text-base font-bold text-[var(--accent-text)] tabular-nums ltr-nums">
                      {formatNumber(unansweredCount)}
                    </div>
                  </div>
                  <div className="cockpit-subrow p-3">
                    <div className="text-[10px] uppercase text-[var(--text-muted)]">{t('test.flagged')}</div>
                    <div className="text-base font-bold text-[var(--warning)] tabular-nums ltr-nums">
                      {formatNumber(flaggedCount)}
                    </div>
                  </div>
                </div>

                <p className="text-xs sm:text-sm text-[var(--text-muted)]">
                  {t('test.confirmSubmitDesc', { answered: formatNumber(answeredCount), total: formatNumber(testMcqs.length) })}
                  {unansweredCount > 0 ? ` ${t('test.unansweredWarning', { count: formatNumber(unansweredCount) })}` : ''}
                </p>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setConfirmSubmitOpen(false)}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-xs sm:text-sm font-semibold text-[var(--text)] cursor-pointer"
                  >
                    {t('test.reviewAnswers')}
                  </button>
                  <button
                    type="button"
                    disabled={submittingTest}
                    onClick={() => void submitUniversityD1Test()}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-[var(--accent)] text-white text-xs sm:text-sm font-bold cursor-pointer"
                  >
                    {submittingTest ? t('common.submitting') : t('test.submitNow')}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* CONFIRM EXIT / ABANDON DIALOG (Triggered by X or Browser Back) */}
          {confirmExitOpen && (
            <div
              className="fixed inset-0 z-[120] bg-[var(--overlay-scrim)] backdrop-blur-sm flex items-center justify-center p-4"
              role="dialog"
              tabIndex={-1}
              data-active-test-dialog
              aria-modal="true"
              aria-label={t('test.exitConfirmTitle')}
            >
              <div className="cockpit-surface-card w-full max-w-md p-5 sm:p-6 space-y-4 text-start">
                <h4
                  className="text-base sm:text-lg font-bold text-[var(--text)]"
                  style={{ fontFamily: 'var(--font-heading)' }}
                >
                  {t('test.exitConfirmTitle')}
                </h4>
                <p className="text-xs sm:text-sm text-[var(--text-muted)]">
                  {t('test.attemptExitCounts')}
                </p>
                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setConfirmExitOpen(false)}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-xs sm:text-sm font-semibold text-[var(--text)] cursor-pointer"
                  >
                    {t('test.stayInTest')}
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmAbandonTest}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-[var(--accent)] text-white text-xs sm:text-sm font-bold cursor-pointer"
                  >
                    {t('test.leaveNow')}
                  </button>
                </div>
              </div>
            </div>
          )}
          </div>,
          document.body
        )}
    </div>
  );
}
export default OverviewPage;
