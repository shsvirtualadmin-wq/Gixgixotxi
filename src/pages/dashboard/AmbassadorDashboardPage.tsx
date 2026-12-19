import { readArenaScheduleWindow } from '../../../cloudflare/arenaScheduleWindow.js';
import { KobanIcon } from '@/components/koban/KobanIcon';
import { MockRegistrationEditor } from '@/components/grand-line/MockRegistration';
import { ExaminerWorkspaceOverview } from '@/components/examiner/ExaminerWorkspaceOverview';
import { getExaminerOverview } from '@/utils/examinerWorkspace';
import React, { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useBodyScrollLock } from '@/utils/scrollLock';
import {
  Plus,
  Upload,
  FileSpreadsheet,
  Trash2,
  Eye,
  EyeOff,
  Pencil,
  CheckCircle2,
  AlertCircle,
  Compass,
  Download,
  Award,
  Users,
  Trophy,
  BarChart3,
  Globe,
  Lock,
  ShieldAlert,
  X,
  RefreshCw,
  ChevronRight,
  Clock,
  Calendar,
  MoreHorizontal,
  Square,
  Play,
} from 'lucide-react';
import { LineLoader, ButtonLineLoader } from '@/components/ui/LineLoader';
import { UserBadges } from '@/components/ui/UserBadges';
import { Logo } from '@/components/ui/Logo';
import { useAuth } from '@/contexts/AuthContext';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import {
  parseAmbassadorQuestionsCsv,
  createAmbassadorTest,
  updateAmbassadorTest,
  togglePublishAmbassadorTest,
  getTestsByCaptain,
  getAllGrandLineTestsForAdmin,
  getAmbassadorTestById,
  deleteAmbassadorTest,
  getTestResultsForCaptain,
  SAMPLE_CSV_TEMPLATE,
  type AmbassadorCustomTest,
  type AmbassadorTestQuestion,
  type AmbassadorTestAttempt,
} from '@/services/ambassadorTestService';
import {
  GrandLineStatusPills,
  GrandLineAdminRowControls,
  useServerSyncedClock,
} from '@/components/admin/GrandLineScheduleSheet';
import {
  CAPTAIN_MONTHLY_GRANT_CAP,
  fetchCaptainGrantSummary,
  type CaptainGrantSummary,
} from '@/services/kobanService';
import {
  pktDatetimeLocalToMs,
  msToPktDatetimeLocal,
  computeGrandLineTestStatus,
  getServerNowMs,
} from '@/utils/grandLineSchedule';
import { BOARDLY_EXAMINER_SINGULAR, GRAND_LINE_NAME } from '@/constants/branding';
import { showApiToast } from '@/lib/api';
import { BoardlyAvatar } from '@/components/ui/BoardlyAvatar';
import {
  type PublicUserProfileSummary,
} from '@/services/publicProfileService';
import { isAdminAccount } from '@/constants/superAdmin';

const SUBJECT_OPTIONS = [
  'Physics',
  'Mathematics',
  'Chemistry',
  'Biology',
  'English',
  'Computer Science',
  'IQ / Analytical',
  'Full Mock',
];

type CaptainTab = 'tests' | 'results' | 'grants';

function getRankSquareClass(rank: number): string {
  if (rank === 1) return 'ncd-rank-square ncd-rank-square--1';
  return 'ncd-rank-square';
}

type ExaminerQuestionMetric = { key: string; position: number; question: string; attempts: number; correct: number; accuracy: number };

function buildExaminerQuestionMetrics(rows: AmbassadorTestAttempt[]): ExaminerQuestionMetric[] {
  const metrics = new Map<string, ExaminerQuestionMetric>();
  rows.forEach((attempt) => {
    (attempt.gradedQuestions || []).forEach((graded, index) => {
      const key = String(graded.id || `question-${graded.position ?? index + 1}`);
      const current = metrics.get(key) || { key, position: Math.max(1, Number(graded.position ?? index + 1)), question: String(graded.question || `Question ${index + 1}`), attempts: 0, correct: 0, accuracy: 0 };
      current.attempts += 1;
      if (graded.isCorrect === true) current.correct += 1;
      current.accuracy = Math.round((current.correct / current.attempts) * 100);
      metrics.set(key, current);
    });
  });
  return Array.from(metrics.values()).sort((a, b) => a.position - b.position);
}

function csvCell(value: unknown): string {
  return '"' + String(value ?? '').replace(/"/g, '""') + '"';
}

function downloadCsv(filename: string, rows: unknown[][]): void {
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function getLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getAttemptDateMs(attempt: AmbassadorTestAttempt): number | null {
  const candidates = [attempt.submittedAt, attempt.createdAt, attempt.date];
  for (const candidate of candidates) {
    if (!candidate) continue;
    let value: number | null = null;
    if (typeof candidate === 'number') value = candidate;
    else if (typeof candidate === 'string') { const parsed = Date.parse(candidate); if (Number.isFinite(parsed)) value = parsed; }
    else if (typeof candidate.toMillis === 'function') { const parsed = Number(candidate.toMillis()); if (Number.isFinite(parsed)) value = parsed; }
    else if (typeof candidate.seconds === 'number') value = candidate.seconds * 1000;
    else if (typeof candidate.toDate === 'function') { const date = candidate.toDate(); const parsed = date instanceof Date ? date.getTime() : NaN; if (Number.isFinite(parsed)) value = parsed; }
    if (value !== null && Number.isFinite(value) && value > 0) return value;
  }
  return null;
}
function getNcdPressHandlers(disabled?: boolean) {
  return {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (disabled) return;
      e.currentTarget.classList.add('is-pressed');
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      e.currentTarget.classList.remove('is-pressed');
    },
    onPointerLeave: (e: React.PointerEvent<HTMLElement>) => {
      e.currentTarget.classList.remove('is-pressed');
    },
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => {
      e.currentTarget.classList.remove('is-pressed');
    },
  };
}

export function AmbassadorDashboardPage() {
  const { user, profile, isAdmin, isSuperAdmin, isCaptain } = useAuth();
  const { subscriptionPlan: ownSubscriptionPlan } = useEffectivePlan();
  const nowMs = useServerSyncedClock(1000);

  // Active tab: My Quizzes | Live Results | Grants
  const [activeTab, setActiveTab] = useState<CaptainTab>('tests');

  // Data state
  const [myTests, setMyTests] = useState<AmbassadorCustomTest[]>([]);
  const [grantSummary, setGrantSummary] = useState<CaptainGrantSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [workspaceError, setWorkspaceError] = useState(false);

  // Results tab state
  const [selectedResultTestId, setSelectedResultTestId] = useState<string>('');
  const [testResults, setTestResults] = useState<AmbassadorTestAttempt[]>([]);
  const [profilesByUid] = useState<Record<string, PublicUserProfileSummary>>({});
  const [loadingResults, setLoadingResults] = useState(false);
  const [resultsError, setResultsError] = useState<string | null>(null);
  const resultsRequestIdRef = useRef(0);
  const [resultSearch, setResultSearch] = useState('');
  const [resultSort, setResultSort] = useState<'rank' | 'score' | 'name'>('rank');
  const [resultDateRange, setResultDateRange] = useState<'all' | '7' | '30'>('all');

  // Create / Edit Quiz Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTestId, setEditingTestId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('Physics');
  const [durationMinutes, setDurationMinutes] = useState<string>('20');
  const [startAtLocalPkt, setStartAtLocalPkt] = useState<string>('');
  const [endAtLocalPkt, setEndAtLocalPkt] = useState('');
  const [canEditWindow, setCanEditWindow] = useState(true);
  const originalWindow = useRef({ start: '', end: '' });
  const [targetQuestionCount, setTargetQuestionCount] = useState<string>('20');
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [csvText, setCsvText] = useState('');
  const [parsedQuestions, setParsedQuestions] = useState<AmbassadorTestQuestion[]>([]);
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [savingTest, setSavingTest] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Quick inline MCQ builder state
  const [draftQ, setDraftQ] = useState('');
  const [draftOptA, setDraftOptA] = useState('');
  const [draftOptB, setDraftOptB] = useState('');
  const [draftOptC, setDraftOptC] = useState('');
  const [draftOptD, setDraftOptD] = useState('');
  const [draftCorrect, setDraftCorrect] = useState<number>(0);

  // Sliding tab bar refs & state
  const tabTrackRef = useRef<HTMLDivElement | null>(null);
  const tabBtnRefs = useRef<Record<CaptainTab, HTMLButtonElement | null>>({
    tests: null,
    results: null,
    grants: null,
  });
  const [tabPillMetric, setTabPillMetric] = useState<{ x: number; width: number }>({
    x: 5,
    width: 110,
  });

  const clampQuestionCount = (raw: string): number => {
    const trimmed = raw.trim();
    if (!trimmed) return 20;
    const parsed = parseInt(trimmed, 10);
    if (!Number.isFinite(parsed)) return 20;
    return Math.max(1, Math.min(200, parsed));
  };

  // Delete confirmation modal state & mobile card overflow menu state
  const [deleteConfirmTest, setDeleteConfirmTest] = useState<AmbassadorCustomTest | null>(null);
  const [deletingTestId, setDeletingTestId] = useState<string | null>(null);
  const [togglingPublishId, setTogglingPublishId] = useState<string | null>(null);
  const [openOverflowTestId, setOpenOverflowTestId] = useState<string | null>(null);

  useEffect(() => {
    if (!openOverflowTestId) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-quiz-overflow-root]')) return;
      setOpenOverflowTestId(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenOverflowTestId(null);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openOverflowTestId]);

  const captainName =
    profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Examiner';

  const loadCaptainWorkspace = useCallback(async () => {
    if (!user?.uid) return;
    setLoading(true);
    setWorkspaceError(false);
    try {
      const [testsList, grants] = await Promise.all([
        isAdmin ? getAllGrandLineTestsForAdmin() : getTestsByCaptain(user.uid),
        fetchCaptainGrantSummary(user.uid).catch(() => null),
      ]);
      setMyTests(testsList);
      setGrantSummary(grants);
      setSelectedResultTestId((current) => current || testsList[0]?.id || '');
    } catch {
      setWorkspaceError(true);
    } finally {
      setLoading(false);
    }
  }, [user?.uid, isAdmin]);

  useEffect(() => {
    loadCaptainWorkspace();
  }, [loadCaptainWorkspace]);

  // Load per-test student results and live-poll only the currently selected test.
  // Request IDs prevent a slow response for a previous selection replacing newer rows.
  const loadResultsForSelected = useCallback(
    async (testId: string, silent = false) => {
      if (!testId) return;
      const requestId = ++resultsRequestIdRef.current;
      if (!silent) {
        setLoadingResults(true);
        setResultsError(null);
      }
      try {
        const rows = await getTestResultsForCaptain(testId);
        if (requestId === resultsRequestIdRef.current) {
          setTestResults(rows);
          if (!silent) setResultsError(null);
        }
      } catch {
        if (requestId === resultsRequestIdRef.current && !silent) {
          setResultsError('We could not load submissions for this test. Check your connection and try again.');
        }
      } finally {
        if (requestId === resultsRequestIdRef.current && !silent) {
          setLoadingResults(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (activeTab !== 'results' || !selectedResultTestId) return;
    setTestResults([]);
    setResultsError(null);
    void loadResultsForSelected(selectedResultTestId, false);
    const selectedTest = myTests.find((t) => t.id === selectedResultTestId);
    const isSelectedLive =
      selectedTest && computeGrandLineTestStatus(selectedTest, Date.now()) === 'live';
    const poll = isSelectedLive
      ? window.setInterval(() => {
          void loadResultsForSelected(selectedResultTestId, true);
        }, 15_000)
      : null;
    return () => {
      if (poll !== null) window.clearInterval(poll);
      resultsRequestIdRef.current += 1;
    };
  }, [activeTab, selectedResultTestId, myTests, loadResultsForSelected]);

  // Re-parse CSV whenever csvText changes
  useEffect(() => {
    if (!csvText.trim()) {
      if (!editingTestId) {
        setParsedQuestions([]);
      }
      setParseErrors([]);
      return;
    }
    const { questions, errors } = parseAmbassadorQuestionsCsv(csvText);
    setParsedQuestions(questions);
    setParseErrors(errors);
    if (questions.length > 0) {
      setTargetQuestionCount(String(Math.max(1, Math.min(200, questions.length))));
    }
  }, [csvText, editingTestId]);

  // Lock background scroll while the Create/Edit Test modal or Delete modal is open
  useBodyScrollLock(modalOpen || Boolean(deleteConfirmTest), 'ambassador-dashboard-modal');
  useEffect(() => {
    const isAnyModalOpen = modalOpen || Boolean(deleteConfirmTest);
    if (!isAnyModalOpen) return;

    document.body.setAttribute('data-fullscreen-modal-open', 'true');
    window.dispatchEvent(new CustomEvent('boardly:modal-change'));

    return () => {
      document.body.removeAttribute('data-fullscreen-modal-open');
      window.dispatchEvent(new CustomEvent('boardly:modal-change'));
    };
  }, [modalOpen, deleteConfirmTest]);

  // Computed stats for the 4 top stat cards
  const testsCreatedCount = myTests.length;
  const totalAttemptsCount = myTests.reduce((acc, t) => acc + (Number(t.attemptsCount) || 0), 0);
  const averageScorePct = (() => {
    const withAttempts = myTests.filter((t) => (Number(t.attemptsCount) || 0) > 0);
    if (withAttempts.length === 0) return 0;
    const weightedSum = withAttempts.reduce(
      (acc, t) => acc + (Number(t.avgScore) || 0) * (Number(t.attemptsCount) || 1),
      0
    );
    const countSum = withAttempts.reduce((acc, t) => acc + (Number(t.attemptsCount) || 1), 0);
    return countSum > 0 ? Math.round(weightedSum / countSum) : 0;
  })();
  const filteredTestResults = React.useMemo(() => {
    const query = resultSearch.trim().toLocaleLowerCase();
    const cutoff = resultDateRange === 'all' ? null : Date.now() - Number(resultDateRange) * 24 * 60 * 60 * 1000;
    const filtered = testResults.filter((row) => {
      const name = String(row.userName || row.studentName || row.name || '').toLocaleLowerCase();
      if (query && !name.includes(query)) return false;
      if (cutoff !== null) { const timestamp = getAttemptDateMs(row); if (timestamp === null || timestamp < cutoff) return false; }
      return true;
    });
    return filtered.sort((a, b) => {
      if (resultSort === 'name') return String(a.userName || a.studentName || '').localeCompare(String(b.userName || b.studentName || ''));
      if (resultSort === 'score') return Number(b.percentage || 0) - Number(a.percentage || 0) || Number(a.timeTakenSeconds || 0) - Number(b.timeTakenSeconds || 0);
      return Number(a.rank ?? Number.MAX_SAFE_INTEGER) - Number(b.rank ?? Number.MAX_SAFE_INTEGER);
    });
  }, [testResults, resultSearch, resultSort, resultDateRange]);
  const resultQuestionMetrics = React.useMemo(() => buildExaminerQuestionMetrics(filteredTestResults), [filteredTestResults]);
  const resultTrend = React.useMemo(() => {
    const days = resultDateRange === '7' ? 7 : resultDateRange === '30' ? 30 : 14;
    const buckets = new Map<string, { label: string; count: number; average: number; total: number }>();
    for (let offset = days - 1; offset >= 0; offset -= 1) {
      const day = new Date(); day.setHours(0, 0, 0, 0); day.setDate(day.getDate() - offset);
      buckets.set(getLocalDateKey(day), { label: day.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), count: 0, average: 0, total: 0 });
    }
    filteredTestResults.forEach((row) => { const timestamp = getAttemptDateMs(row); if (timestamp === null) return; const key = getLocalDateKey(new Date(timestamp)); const bucket = buckets.get(key); if (bucket) { bucket.count += 1; bucket.total += Number(row.percentage || 0); bucket.average = Math.round(bucket.total / bucket.count); } });
    return Array.from(buckets.entries()).map(([key, value]) => ({ key, ...value }));
  }, [filteredTestResults, resultDateRange]);
  const filteredAveragePct = filteredTestResults.length ? Math.round(filteredTestResults.reduce((sum, row) => sum + Number(row.percentage || 0), 0) / filteredTestResults.length) : 0;
  const resultAveragePct = filteredAveragePct;
  const resultCompletionPct = (() => {
    const expected = Number(myTests.find((test) => test.id === selectedResultTestId)?.attemptsCount || 0);
    return expected > 0 ? Math.min(100, Math.round((testResults.length / expected) * 100)) : null;
  })();
  const resultGradedAttemptCount = filteredTestResults.filter((row) => Array.isArray(row.gradedQuestions) && row.gradedQuestions.length > 0).length;
  const hardestQuestions = resultQuestionMetrics.filter((question) => question.attempts > 0).slice().sort((a, b) => a.accuracy - b.accuracy || b.attempts - a.attempts).slice(0, 5);

  const exportStudentResults = () => {
    const selectedTest = myTests.find((test) => test.id === selectedResultTestId);
    if (!selectedTest || filteredTestResults.length === 0) return;
    const filename = 'boardly-' + selectedTest.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '-results.csv';
    downloadCsv(filename, [
      ['Rank', 'Student', 'Score', 'Total Questions', 'Accuracy (%)', 'Time Taken (seconds)', 'Submission Date'],
      ...filteredTestResults.map((row, index) => [row.rank ?? index + 1, row.userName || row.studentName || 'Student', row.score, row.totalQuestions, row.percentage, row.timeTakenSeconds, row.date || '']),
    ]);
  };

  const exportQuestionAnalysis = () => {
    const selectedTest = myTests.find((test) => test.id === selectedResultTestId);
    if (!selectedTest || resultQuestionMetrics.length === 0) return;
    const filename = 'boardly-' + selectedTest.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '-question-analysis.csv';
    downloadCsv(filename, [
      ['Question Number', 'Question', 'Attempts', 'Correct Answers', 'Accuracy (%)', 'Incorrect Rate (%)'],
      ...resultQuestionMetrics.map((question) => [question.position, question.question, question.attempts, question.correct, question.accuracy, 100 - question.accuracy]),
    ]);
  };
  const grantsUsedThisMonth = grantSummary?.usedThisMonth ?? 0;
  const grantsMonthlyCap = grantSummary?.monthlyCap ?? CAPTAIN_MONTHLY_GRANT_CAP;
  const grantsRemainingThisMonth = grantSummary?.remainingThisMonth ?? CAPTAIN_MONTHLY_GRANT_CAP;

  const overview = getExaminerOverview(myTests, nowMs, user?.uid, Boolean(isSuperAdmin));
  const { nextMock } = overview;
  const displayedTests = nextMock
    ? [nextMock, ...myTests.filter((test) => test.id !== nextMock.id)]
    : myTests;

  const handleTestUpdated = (updated: AmbassadorCustomTest) => {
    setMyTests((previous) =>
      previous.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
    );
  };

  // Measure sliding tab indicator position
  const updateTabIndicator = useCallback(() => {
    const trackEl = tabTrackRef.current;
    const btnEl = tabBtnRefs.current[activeTab];
    if (!trackEl || !btnEl) return;
    const trackRect = trackEl.getBoundingClientRect();
    const btnRect = btnEl.getBoundingClientRect();
    setTabPillMetric({
      x: Math.round(btnRect.left - trackRect.left),
      width: Math.round(btnRect.width),
    });
  }, [activeTab]);

  useLayoutEffect(() => {
    updateTabIndicator();
  }, [updateTabIndicator, testsCreatedCount, totalAttemptsCount, grantsUsedThisMonth]);

  useEffect(() => {
    window.addEventListener('resize', updateTabIndicator);
    return () => window.removeEventListener('resize', updateTabIndicator);
  }, [updateTabIndicator]);

  const resetDraftQuestion = () => {
    setDraftQ('');
    setDraftOptA('');
    setDraftOptB('');
    setDraftOptC('');
    setDraftOptD('');
    setDraftCorrect(0);
  };

  const handleAddDraftQuestion = () => {
    if (!draftQ.trim() || !draftOptA.trim() || !draftOptB.trim() || !draftOptC.trim() || !draftOptD.trim()) {
      showApiToast('Fill the question text and all 4 options before adding.', 'error');
      return;
    }
    const next: AmbassadorTestQuestion = {
      id: `q_manual_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      position: parsedQuestions.length,
      question: draftQ.trim(),
      options: [draftOptA.trim(), draftOptB.trim(), draftOptC.trim(), draftOptD.trim()],
      correctIndex: draftCorrect,
      topic: subject,
      difficulty: 'medium',
    };
    setParsedQuestions((prev) => {
      const updated = [...prev, next];
      setTargetQuestionCount(String(Math.max(1, Math.min(200, updated.length))));
      return updated;
    });
    resetDraftQuestion();
  };

  const openCreateModal = () => {
    setEditingTestId(null);
    setTitle('');
    setSubject('Physics');
    setDurationMinutes('20');
    setStartAtLocalPkt('');
    setEndAtLocalPkt('');
    setCanEditWindow(true);
    originalWindow.current = { start: '', end: '' };
    setTargetQuestionCount('20');
    setVisibility('public');
    setCsvText('');
    setParsedQuestions([]);
    setParseErrors([]);
    setSubmitError(null);
    resetDraftQuestion();
    setModalOpen(true);
  };

  const openEditModal = async (testItem: AmbassadorCustomTest) => {
    setEditingTestId(testItem.id);
    setTitle(testItem.title);
    setSubject(testItem.subject);
    setDurationMinutes(String(Math.max(5, Math.min(240, testItem.durationMinutes || 20))));
    const start = msToPktDatetimeLocal(testItem.startAt);
    const end = msToPktDatetimeLocal(testItem.endAt);
    originalWindow.current = { start, end };
    setStartAtLocalPkt(start);
    setEndAtLocalPkt(end);
    setCanEditWindow(Boolean(isSuperAdmin || testItem.captainUid === user?.uid) &&
      (testItem.statusMode ?? 'auto') === 'auto');
    setTargetQuestionCount(String(Math.max(1, Math.min(200, testItem.questionCount || 20))));
    setVisibility(testItem.visibility || 'public');
    setCsvText('');
    setParseErrors([]);
    setSubmitError(null);
    resetDraftQuestion();
    setParsedQuestions(testItem.questions || []);
    setModalOpen(true);

    try {
      const fullTest = await getAmbassadorTestById(testItem.id, true);
      if (fullTest && fullTest.questions.length > 0) {
        setParsedQuestions(fullTest.questions);
        setTargetQuestionCount(String(Math.max(1, Math.min(200, fullTest.questions.length))));
      }
    } catch {
      // keep existing metadata
    }
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const content = String(ev.target?.result || '');
      setCsvText(content);
    };
    reader.readAsText(file);
  };

  const handleDownloadSampleCsv = () => {
    const blob = new Blob([SAMPLE_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'boardly_captain_test_template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveAndPublishTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSubmitError(null);

    if (!title.trim()) {
      const msg = 'Please enter a test title.';
      setSubmitError(msg);
      showApiToast(msg, 'error');
      return;
    }

    const clampedCount = clampQuestionCount(targetQuestionCount);
    setTargetQuestionCount(String(clampedCount));

    const questionsToSave =
      parsedQuestions.length > clampedCount
        ? parsedQuestions.slice(0, clampedCount)
        : parsedQuestions.slice(0, 200);

    if (questionsToSave.length === 0) {
      const msg = 'Please upload or paste at least 1 valid question.';
      setSubmitError(msg);
      showApiToast(msg, 'error');
      return;
    }

    const parsedDuration = Math.max(5, Math.min(240, parseInt(durationMinutes, 10) || 20));
    const datesChanged = canEditWindow && (
      startAtLocalPkt !== originalWindow.current.start || endAtLocalPkt !== originalWindow.current.end
    );
    const startAt = pktDatetimeLocalToMs(startAtLocalPkt);
    const endAt = pktDatetimeLocalToMs(endAtLocalPkt);
    if (datesChanged && ((startAtLocalPkt && !startAt) || (endAtLocalPkt && !endAt))) {
      setSubmitError('Enter a valid opening and closing date and time (PKT).');
      return;
    }
    const schedule = readArenaScheduleWindow(datesChanged ? { startAt, endAt } : undefined, getServerNowMs());
    if (!schedule.ok) {
      setSubmitError(schedule.error);
      return;
    }

    setSavingTest(true);
    try {
      if (editingTestId) {
        await updateAmbassadorTest(editingTestId, {
          title: title.trim(),
          subject,
          durationMinutes: parsedDuration,
          scheduleWindow: schedule.window ?? undefined,
          visibility,
          status: 'published',
          questions: questionsToSave,
        });
        showApiToast('Quiz updated successfully.', 'success');
      } else {
        await createAmbassadorTest({
          title: title.trim(),
          subject,
          durationMinutes: parsedDuration,
          scheduleWindow: schedule.window ?? undefined,
          visibility,
          status: 'published',
          questions: questionsToSave,
          captainUid: user.uid,
          captainName,
          crewName: `${GRAND_LINE_NAME} Live Quiz`,
        });
        showApiToast(
          `Published "${title.trim()}" (${questionsToSave.length} questions)!`,
          'success'
        );
      }

      setModalOpen(false);
      await loadCaptainWorkspace();
    } catch (err: any) {
      const errorMsg =
        err?.code && !String(err?.message || '').includes(err.code)
          ? `${err?.message || 'Error'} (${err.code})`
          : err?.message || 'Could not save quiz.';
      setSubmitError(errorMsg);
    } finally {
      setSavingTest(false);
    }
  };

  const handleTogglePublish = async (testItem: AmbassadorCustomTest) => {
    setTogglingPublishId(testItem.id);
    const nextStatus = testItem.status === 'published' ? 'unpublished' : 'published';
    try {
      await togglePublishAmbassadorTest(testItem.id, { status: nextStatus });
      setMyTests((prev) =>
        prev.map((t) =>
          t.id === testItem.id
            ? {
                ...t,
                status: nextStatus,
                isPublic: t.visibility === 'public' && nextStatus === 'published',
              }
            : t
        )
      );
      showApiToast(
        nextStatus === 'published' ? 'Test is now published.' : 'Test unpublished.',
        'success'
      );
    } catch (err: any) {
      showApiToast(err?.message || 'Could not update publish status.', 'error');
    } finally {
      setTogglingPublishId(null);
    }
  };

  const handleConfirmDeleteTest = async () => {
    if (!deleteConfirmTest) return;
    setDeletingTestId(deleteConfirmTest.id);
    try {
      await deleteAmbassadorTest(deleteConfirmTest.id);
      setMyTests((prev) => prev.filter((t) => t.id !== deleteConfirmTest.id));
      if (selectedResultTestId === deleteConfirmTest.id) {
        setSelectedResultTestId('');
      }
      showApiToast('Test deleted.', 'success');
      setDeleteConfirmTest(null);
    } catch (err: any) {
      showApiToast(err?.message || 'Failed to delete test.', 'error');
    } finally {
      setDeletingTestId(null);
    }
  };

  return (
    <div className="ncd-root w-full max-w-full min-w-0 overflow-x-hidden space-y-5 pb-[calc(96px+env(safe-area-inset-bottom,0px))]">
      {/* ── 1. HEADER CARD (28px radius, 24px padding) & 2. STAT TILES ────────── */}
      <div className="ncd-card">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-center gap-3 flex-wrap">
              <Logo
                compact
                height={24}
                style={{ color: 'var(--cw-text)' }}
              />
              <div className="ncd-chip-red w-fit">
                <Award size={12} aria-hidden="true" />
                <span>{BOARDLY_EXAMINER_SINGULAR} Panel</span>
              </div>
            </div>
            <div className="flex items-center gap-2.5 flex-wrap pt-0.5">
              <h1
                className="font-heading tracking-tight leading-none break-words hyphens-none"
                style={{
                  fontSize: 'clamp(28px, 6vw, 38px)',
                  color: 'var(--cw-text)',
                }}
              >
                Examiner Dashboard
              </h1>
              <UserBadges
                planTier={ownSubscriptionPlan}
                isAdmin={Boolean(isAdmin || isSuperAdmin)}
                isExaminer={isCaptain}
                preferExplicitProps
                size="md"
              />
            </div>
            <p className="text-xs sm:text-sm break-words hyphens-none" style={{ color: 'var(--cw-muted)' }}>
              <span className="font-bold">{captainName}</span> · {GRAND_LINE_NAME} Live Quiz Host · Earn up to{' '}
              <span className="font-bold" style={{ color: 'var(--cw-text)' }}>
                5,000 Kobans/month
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to="/grand-line"
              title={`Explore ${GRAND_LINE_NAME}`}
              aria-label={`Explore ${GRAND_LINE_NAME}`}
              {...getNcdPressHandlers()}
              className="ncd-btn ncd-glass min-h-[44px] px-4 py-2.5 text-xs sm:text-sm whitespace-nowrap"
              style={{ color: 'var(--cw-text)' }}
            >
              <Compass size={15} style={{ color: 'var(--cw-red-text)' }} className="shrink-0" />
              <span>{GRAND_LINE_NAME}</span>
            </Link>

            <button
              type="button"
              onClick={openCreateModal}
              {...getNcdPressHandlers()}
              className="ncd-btn ncd-glass-red min-h-[44px] px-5 py-2.5 text-xs sm:text-sm whitespace-nowrap"
            >
              <Plus size={16} />
              <span>Create Test</span>
            </button>
          </div>
        </div>

        {/* ── 2. STAT TILES (4 in a row on desktop, 2x2 on mobile) ───────────── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-6 items-stretch">
          <div className="ncd-stat-tile min-h-[96px] h-full flex flex-col justify-between min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-xs font-medium truncate"
                style={{ color: 'var(--cw-muted)' }}
              >
                Tests created
              </span>
              <span className="ncd-stat-icon-badge shrink-0">
                <FileSpreadsheet size={15} />
              </span>
            </div>
            <p
              className="font-heading text-2xl sm:text-3xl mt-2 tabular-nums leading-none"
              style={{ color: 'var(--cw-text)' }}
            >
              {loading ? '—' : testsCreatedCount}
            </p>
          </div>

          <div className="ncd-stat-tile min-h-[96px] h-full flex flex-col justify-between min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-xs font-medium truncate"
                style={{ color: 'var(--cw-muted)' }}
              >
                Total attempts
              </span>
              <span className="ncd-stat-icon-badge shrink-0">
                <BarChart3 size={15} />
              </span>
            </div>
            <p
              className="font-heading text-2xl sm:text-3xl mt-2 tabular-nums leading-none"
              style={{ color: 'var(--cw-text)' }}
            >
              {loading ? '—' : totalAttemptsCount}
            </p>
          </div>

          <div className="ncd-stat-tile min-h-[96px] h-full flex flex-col justify-between min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-xs font-medium truncate"
                style={{ color: 'var(--cw-muted)' }}
              >
                Average score
              </span>
              <span className="ncd-stat-icon-badge shrink-0">
                <Trophy size={15} />
              </span>
            </div>
            <p
              className="font-heading text-2xl sm:text-3xl mt-2 tabular-nums leading-none"
              style={{ color: 'var(--cw-text)' }}
            >
              {loading ? '—' : `${averageScorePct}%`}
            </p>
          </div>

          <div className="ncd-stat-tile min-h-[96px] h-full flex flex-col justify-between min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-xs font-medium truncate"
                style={{ color: 'var(--cw-muted)' }}
              >
                Monthly grants
              </span>
              <span className="ncd-stat-icon-badge shrink-0">
                <KobanIcon size={17} decorative />
              </span>
            </div>
            <p
              className="font-heading text-xl sm:text-2xl mt-2 tabular-nums leading-none"
              style={{ color: 'var(--cw-text)' }}
            >
              {loading ? '—' : `${grantsUsedThisMonth.toLocaleString()}/${grantsMonthlyCap.toLocaleString()}`}
            </p>
          </div>
        </div>
      </div>

      {/* ── 3. TAB BAR: My Quizzes | Live Results | Grants + Refresh Glass Pill ─ */}
      <div className="flex items-center justify-between gap-2.5 pb-1">
        <div
          ref={tabTrackRef}
          role="tablist"
          aria-label="Captain workspace sections"
          className="ncd-tab-track overflow-x-auto no-scrollbar max-w-full"
        >
          {/* Sliding Red Glass Pill */}
          <div
            aria-hidden="true"
            className="ncd-tab-pill"
            style={{
              width: `${tabPillMetric.width}px`,
              translate: `${tabPillMetric.x}px 0`,
            }}
          />

          {(
            [
              { id: 'tests', label: 'My Quizzes', count: testsCreatedCount },
              { id: 'results', label: 'Live Results', count: totalAttemptsCount },
              { id: 'grants', label: 'Grants', count: grantSummary?.history.length ?? 0 },
            ] as const
          ).map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                ref={(el) => {
                  tabBtnRefs.current[t.id] = el;
                }}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(t.id)}
                {...getNcdPressHandlers()}
                className="ncd-btn relative z-10 min-h-[38px] px-3.5 sm:px-4 py-1.5 text-xs sm:text-sm font-bold shrink-0"
                style={{
                  color: active ? '#ffffff' : 'var(--cw-muted)',
                }}
              >
                <span>{t.label}</span>
                <span
                  className="ncd-tab-count tabular-nums"
                  style={{
                    backgroundColor: active
                      ? 'rgba(0, 0, 0, 0.24)'
                      : 'var(--cw-card2)',
                    color: active ? '#ffffff' : 'var(--cw-muted)',
                  }}
                >
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={loadCaptainWorkspace}
          disabled={loading}
          {...getNcdPressHandlers(loading)}
          className="ncd-btn ncd-glass min-h-[44px] min-w-[44px] px-4 text-xs font-bold shrink-0"
          style={{ color: 'var(--cw-text)' }}
          title="Refresh workspace"
          aria-label="Refresh workspace"
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </div>

      {/* ── 4. TAB 1: MY TESTS ───────────────────────────────────────────────── */}
      {activeTab === 'tests' && (
        <div className="space-y-3">
          {!loading && myTests.length > 0 && (
            <div className="flex items-center justify-between gap-2 px-1">
              <h2 className="font-heading text-lg font-bold">My Quizzes</h2>
              <span className="text-sm" style={{ color: 'var(--cw-muted)' }}>
                {myTests.length} {myTests.length === 1 ? 'test' : 'tests'}
              </span>
            </div>
          )}
          {!loading && !workspaceError && (
            <ExaminerWorkspaceOverview
              {...overview}
              nowMs={nowMs}
              onCreate={openCreateModal}
              onUpdated={handleTestUpdated}
              onReview={(testId) => {
                setSelectedResultTestId(testId);
                setActiveTab('results');
              }}
            />
          )}
          {loading ? (
            <LineLoader context="dashboard" variant="section" />
          ) : workspaceError ? (
            <div className="ncd-card space-y-3">
              <p role="alert">Could not load your quizzes. Try refreshing the workspace.</p>
              <button type="button" className="ncd-btn ncd-glass min-h-[44px] px-4 text-sm" onClick={loadCaptainWorkspace}>
                Try again
              </button>
            </div>
          ) : myTests.length === 0 ? (
            <div className="ncd-card text-center py-10">
              <FileSpreadsheet
                size={32}
                className="mx-auto mb-2.5"
                style={{ color: 'var(--cw-muted)' }}
              />
              <p className="text-sm font-bold" style={{ color: 'var(--cw-text)' }}>
                No Examiner tests created yet
              </p>
              <p
                className="text-xs mt-1 max-w-md mx-auto"
                style={{ color: 'var(--cw-muted)' }}
              >
                Click &ldquo;Create Test&rdquo; above to upload questions and publish your first test to {GRAND_LINE_NAME}.
              </p>
              <button
                type="button"
                onClick={openCreateModal}
                {...getNcdPressHandlers()}
                className="ncd-btn ncd-glass-red mt-4 min-h-[44px] px-5 py-2.5 text-xs"
              >
                <Plus size={14} />
                <span>Create Your First Test</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-4 items-stretch">
              {displayedTests.map((t) => {
                const isNextMock = t.id === nextMock?.id && Boolean(t.startAt);
                const isPublished = t.status === 'published';
                const isPublic = t.visibility === 'public';
                const qCount = Number(t.questionCount) || 0;
                const aCount = Number(t.attemptsCount) || 0;
                const isOverflowOpen = openOverflowTestId === t.id;

                return (
                  <article
                    key={t.id}
                    data-captain-quiz-card="true"
                    className="ncd-test-row w-full min-w-0 h-full flex flex-col justify-between gap-3.5"
                  >
                    <div className="w-full min-w-0 flex-1 flex flex-col gap-2.5">
                      {/* Row 1: Badges in a single horizontal flex-wrap row */}
                      <div className="flex flex-row items-center gap-2 flex-wrap min-w-0">
                        {isNextMock && <span className="ncd-chip-red">Next mock</span>}
                        <span className={isNextMock ? "ncd-chip-muted" : "ncd-chip-red whitespace-nowrap"}>{t.subject}</span>

                        <span className={`${isPublic ? 'ncd-chip-green' : 'ncd-chip-muted'} whitespace-nowrap`}>
                          {isPublic ? <Globe size={11} className="shrink-0" /> : <Lock size={11} className="shrink-0" />}
                          <span>{isPublic ? 'Public' : 'Private'}</span>
                        </span>

                        {!isPublished && (
                          <span className="ncd-chip-gold whitespace-nowrap">Unpublished</span>
                        )}

                        <GrandLineStatusPills
                          test={t}
                          nowMs={nowMs}
                          showWindow={true}
                          showCountdown={true}
                        />
                      </div>

                      {/* Row 2: Quiz title on its own full-width line (normal wrapping, 2 lines max, tooltip) */}
                      <h3
                        title={t.title}
                        className="w-full min-w-0 text-lg font-bold leading-snug tracking-normal break-words hyphens-none [word-break:normal] line-clamp-2"
                        style={{ color: 'var(--cw-text)' }}
                      >
                        {t.title}
                      </h3>

                      {/* Row 3: Stats in one wrapping line, small muted text */}
                      <div
                        className="flex items-center gap-x-2 gap-y-1 text-xs flex-wrap tabular-nums min-w-0"
                        style={{ color: 'var(--cw-muted)' }}
                      >
                        <span className="whitespace-nowrap">
                          {qCount} {qCount === 1 ? 'question' : 'questions'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="whitespace-nowrap">
                          {aCount} {aCount === 1 ? 'attempt' : 'attempts'}
                        </span>
                        {typeof t.avgScore === 'number' && aCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="whitespace-nowrap">Avg {Math.round(t.avgScore)}%</span>
                          </>
                        )}
                      </div>
                    </div>

                    {!isNextMock && <MockRegistrationEditor testId={t.id} />}

                    {/* Row 4: Action buttons (flex-wrap left-aligned on >=768px; primary + "..." overflow menu on <768px) */}
                    <div
                      className="w-full min-w-0 pt-3 border-t"
                      style={{ borderColor: 'var(--cw-line)' }}
                    >
                      <GrandLineAdminRowControls
                        test={t}
                        nowMs={nowMs}
                        allowOwner={true}
                        onUpdated={handleTestUpdated}
                        render={({
                          status: effectiveStatus,
                          canManageTests,
                          canEndTests,
                          openSchedule,
                          openEndNow,
                          openMakeLive,
                        }) => (
                          <>
                            {/* Tablet & Desktop (>=768px): all actions in a clean flex-wrap row, left-aligned */}
                            <div className="hidden md:flex flex-wrap items-center justify-start gap-2 w-full min-w-0">
                              <button
                                type="button"
                                onClick={() => openEditModal(t)}
                                {...getNcdPressHandlers()}
                                className="ncd-btn ncd-glass min-h-[38px] px-3.5 py-1.5 text-xs whitespace-nowrap"
                                style={{ color: 'var(--cw-text)' }}
                              >
                                <Pencil size={13} className="shrink-0" />
                                <span>Edit</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedResultTestId(t.id);
                                  setActiveTab('results');
                                }}
                                {...getNcdPressHandlers()}
                                className="ncd-btn ncd-glass min-h-[38px] px-3.5 py-1.5 text-xs whitespace-nowrap"
                                style={{ color: 'var(--cw-text)' }}
                              >
                                <BarChart3 size={13} className="shrink-0" />
                                <span>Results</span>
                              </button>

                              <button
                                type="button"
                                onClick={openSchedule}
                                className={`inline-flex items-center gap-1.5 rounded-full font-bold border transition-colors cursor-pointer whitespace-nowrap min-h-[38px] px-3.5 py-1.5 text-xs ${
                                  canManageTests
                                    ? 'border-[var(--border)] bg-[var(--surface-2)] hover:border-[var(--accent)] text-[var(--text)]'
                                    : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300/80 opacity-80'
                                }`}
                              >
                                {canManageTests ? (
                                  <Calendar size={13} className="text-[#ef4444] shrink-0" />
                                ) : (
                                  <Lock size={12} className="text-amber-600 dark:text-amber-400 shrink-0" />
                                )}
                                <span>Schedule &amp; Status</span>
                              </button>

                              {effectiveStatus === 'live' && (
                                <button
                                  type="button"
                                  data-testid={`grand-line-end-now-${t.id}`}
                                  onClick={openEndNow}
                                  className={`inline-flex items-center gap-1.5 rounded-full font-bold border transition-colors cursor-pointer whitespace-nowrap min-h-[38px] px-3.5 py-1.5 text-xs ${
                                    canEndTests
                                      ? 'border-red-500/30 bg-red-500/12 hover:bg-red-500/20 text-red-600 dark:text-red-300'
                                      : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300/80 opacity-80'
                                  }`}
                                >
                                  {canEndTests ? (
                                    <Square size={12} className="shrink-0" />
                                  ) : (
                                    <Lock size={12} className="text-amber-600 dark:text-amber-400 shrink-0" />
                                  )}
                                  <span>End now</span>
                                </button>
                              )}

                              {effectiveStatus === 'ended' && (
                                <button
                                  type="button"
                                  onClick={openMakeLive}
                                  className={`inline-flex items-center gap-1.5 rounded-full font-bold border transition-colors cursor-pointer whitespace-nowrap min-h-[38px] px-3.5 py-1.5 text-xs ${
                                    canManageTests
                                      ? 'border-emerald-500/30 bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                      : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300/80 opacity-80'
                                  }`}
                                >
                                  {canManageTests ? (
                                    <Play size={12} className="shrink-0" />
                                  ) : (
                                    <Lock size={12} className="text-amber-600 dark:text-amber-400 shrink-0" />
                                  )}
                                  <span>Make Live</span>
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => handleTogglePublish(t)}
                                disabled={togglingPublishId === t.id}
                                {...getNcdPressHandlers(togglingPublishId === t.id)}
                                className="ncd-btn ncd-glass min-h-[38px] px-3.5 py-1.5 text-xs whitespace-nowrap relative overflow-hidden"
                                style={{ color: 'var(--cw-text)' }}
                              >
                                {isPublished ? <EyeOff size={13} className="shrink-0" /> : <Eye size={13} className="shrink-0" />}
                                <span>
                                  {togglingPublishId === t.id
                                    ? 'Saving...'
                                    : isPublished
                                    ? 'Unpublish'
                                    : 'Publish'}
                                </span>
                                {togglingPublishId === t.id && <ButtonLineLoader />}
                              </button>

                              <button
                                type="button"
                                onClick={() => setDeleteConfirmTest(t)}
                                {...getNcdPressHandlers()}
                                className="ncd-btn ncd-btn-delete"
                                title="Delete Test"
                                aria-label={`Delete test ${t.title}`}
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>

                            {/* Mobile (<768px): primary actions (Edit, Results) visible + "..." overflow menu for secondary actions */}
                            <div className="flex md:hidden flex-wrap items-center justify-between gap-2 w-full min-w-0">
                              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                                <button
                                  type="button"
                                  onClick={() => openEditModal(t)}
                                  {...getNcdPressHandlers()}
                                  className="ncd-btn ncd-glass flex-1 min-h-[40px] px-3.5 py-2 text-xs whitespace-nowrap"
                                  style={{ color: 'var(--cw-text)' }}
                                >
                                  <Pencil size={13} className="shrink-0" />
                                  <span>Edit</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedResultTestId(t.id);
                                    setActiveTab('results');
                                  }}
                                  {...getNcdPressHandlers()}
                                  className="ncd-btn ncd-glass flex-1 min-h-[40px] px-3.5 py-2 text-xs whitespace-nowrap"
                                  style={{ color: 'var(--cw-text)' }}
                                >
                                  <BarChart3 size={13} className="shrink-0" />
                                  <span>Results</span>
                                </button>
                              </div>

                              <div className="relative" data-quiz-overflow-root="true">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenOverflowTestId((prev) => (prev === t.id ? null : t.id))
                                  }
                                  aria-haspopup="menu"
                                  aria-expanded={isOverflowOpen}
                                  aria-label={`More actions for ${t.title}`}
                                  {...getNcdPressHandlers()}
                                  className="ncd-btn ncd-glass min-h-[40px] min-w-[40px] px-2.5 py-2 text-xs"
                                  style={{ color: 'var(--cw-text)' }}
                                >
                                  <MoreHorizontal size={16} />
                                </button>

                                {isOverflowOpen && (
                                  <div
                                    role="menu"
                                    aria-label={`Actions for ${t.title}`}
                                    className="absolute right-0 bottom-[calc(100%+8px)] z-30 w-52 max-w-[calc(100vw-32px)] rounded-2xl border p-1.5 shadow-xl flex flex-col gap-1"
                                    style={{
                                      backgroundColor: 'var(--cw-card)',
                                      borderColor: 'var(--cw-line)',
                                    }}
                                  >
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenOverflowTestId(null);
                                        openSchedule();
                                      }}
                                      className="w-full min-h-[38px] px-3 py-2 rounded-xl text-left text-xs font-bold flex items-center gap-2 hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                                      style={{ color: 'var(--cw-text)' }}
                                    >
                                      <Calendar size={14} className="text-[#ef4444] shrink-0" />
                                      <span>Schedule &amp; Status</span>
                                    </button>

                                    {effectiveStatus === 'live' && (
                                      <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                          setOpenOverflowTestId(null);
                                          openEndNow();
                                        }}
                                        className="w-full min-h-[38px] px-3 py-2 rounded-xl text-left text-xs font-bold flex items-center gap-2 text-red-600 dark:text-red-300 hover:bg-red-500/10 transition-colors cursor-pointer"
                                      >
                                        <Square size={13} className="shrink-0" />
                                        <span>End now</span>
                                      </button>
                                    )}

                                    {effectiveStatus === 'ended' && (
                                      <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                          setOpenOverflowTestId(null);
                                          openMakeLive();
                                        }}
                                        className="w-full min-h-[38px] px-3 py-2 rounded-xl text-left text-xs font-bold flex items-center gap-2 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10 transition-colors cursor-pointer"
                                      >
                                        <Play size={13} className="shrink-0" />
                                        <span>Make Live</span>
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      role="menuitem"
                                      disabled={togglingPublishId === t.id}
                                      onClick={() => {
                                        setOpenOverflowTestId(null);
                                        void handleTogglePublish(t);
                                      }}
                                      className="w-full min-h-[38px] px-3 py-2 rounded-xl text-left text-xs font-bold flex items-center gap-2 hover:bg-[var(--surface-hover)] transition-colors cursor-pointer disabled:opacity-50"
                                      style={{ color: 'var(--cw-text)' }}
                                    >
                                      {isPublished ? (
                                        <EyeOff size={14} className="shrink-0" />
                                      ) : (
                                        <Eye size={14} className="shrink-0" />
                                      )}
                                      <span>
                                        {togglingPublishId === t.id
                                          ? 'Saving...'
                                          : isPublished
                                          ? 'Unpublish'
                                          : 'Publish'}
                                      </span>
                                    </button>

                                    <div
                                      className="my-0.5 border-t"
                                      style={{ borderColor: 'var(--cw-line)' }}
                                    />

                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenOverflowTestId(null);
                                        setDeleteConfirmTest(t);
                                      }}
                                      className="w-full min-h-[38px] px-3 py-2 rounded-xl text-left text-xs font-bold flex items-center gap-2 hover:bg-red-500/10 transition-colors cursor-pointer"
                                      style={{ color: 'var(--cw-red-text)' }}
                                    >
                                      <Trash2 size={14} className="shrink-0" />
                                      <span>Delete</span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </>
                        )}
                      />
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── 5 & 6. TAB 2: RESULTS & STUDENT SCORES/RANKING ───────────────────── */}
      {activeTab === 'results' && (
        <div className="space-y-4">
          {myTests.length === 0 ? (
            <div className="ncd-card text-center py-10">
              <Trophy
                size={32}
                className="mx-auto mb-2.5"
                style={{ color: 'var(--cw-muted)' }}
              />
              <p className="text-sm font-bold" style={{ color: 'var(--cw-text)' }}>
                No tests to show results for
              </p>
              <p className="text-xs mt-1" style={{ color: 'var(--cw-muted)' }}>
                Create and publish a test first so students can attempt it.
              </p>
            </div>
          ) : (
            <>
              {/* 5. Results test picker card */}
              <div className="ncd-card space-y-3.5">
                <label
                  className="block text-xs font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--cw-muted)' }}
                >
                  SELECT TEST TO VIEW STUDENT RANKINGS
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 items-stretch">
                  {myTests.map((t) => {
                    const isSelected = selectedResultTestId === t.id;
                    const aCount = Number(t.attemptsCount) || 0;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setSelectedResultTestId(t.id)}
                        {...getNcdPressHandlers()}
                        className={`ncd-picker-btn min-h-[64px] w-full min-w-0 flex items-center justify-between gap-3 ${
                          isSelected ? 'is-selected' : ''
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <p
                            title={t.title}
                            className="text-xs sm:text-sm font-bold break-words hyphens-none [word-break:normal] line-clamp-2"
                            style={{ color: 'var(--cw-text)' }}
                          >
                            {t.title}
                          </p>
                          <p
                            className="text-[11px] mt-1 tabular-nums flex items-center gap-1.5 flex-wrap"
                            style={{ color: 'var(--cw-muted)' }}
                          >
                            <span className="whitespace-nowrap">{t.subject}</span>
                            <span aria-hidden="true">·</span>
                            <span className="whitespace-nowrap">
                              {aCount} {aCount === 1 ? 'attempt' : 'attempts'}
                            </span>
                          </p>
                        </div>
                        <ChevronRight
                          size={16}
                          className="shrink-0"
                          style={{
                            color: isSelected ? 'var(--cw-red-text)' : 'var(--cw-muted)',
                          }}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 6. Student scores & ranking card */}
              <div className="ncd-card space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3
                      className="text-xs font-semibold uppercase tracking-wider"
                      style={{ color: 'var(--cw-muted)' }}
                    >
                      STUDENT SCORES &amp; RANKING
                    </h3>
                    {!loadingResults && !resultsError && (
                      <span
                        className="text-xs tabular-nums"
                        style={{ color: 'var(--cw-muted)' }}
                      >
                        {testResults.length} {testResults.length === 1 ? 'submission' : 'submissions'}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadResultsForSelected(selectedResultTestId, false)}
                    disabled={loadingResults || !selectedResultTestId}
                    className="ncd-btn ncd-glass min-h-[38px] px-3 py-2 text-xs disabled:opacity-50"
                    aria-label="Refresh student results"
                  >
                    <RefreshCw size={13} className={loadingResults ? 'animate-spin' : ''} />
                    <span>Refresh results</span>
                  </button>
                </div>

                {loadingResults ? (
                  <LineLoader context="results" variant="section" />
                ) : resultsError ? (
                  <div className="ncd-empty-box" role="alert">
                    <AlertCircle size={26} className="mx-auto mb-2" style={{ color: 'var(--cw-red-text)' }} />
                    <p className="text-xs sm:text-sm font-bold" style={{ color: 'var(--cw-text)' }}>
                      Could not load student results
                    </p>
                    <p className="text-xs mt-1 mb-3" style={{ color: 'var(--cw-muted)' }}>
                      {resultsError}
                    </p>
                    <button
                      type="button"
                      onClick={() => void loadResultsForSelected(selectedResultTestId, false)}
                      className="ncd-btn ncd-glass-red min-h-[40px] px-4 py-2 text-xs"
                    >
                      <RefreshCw size={13} />
                      <span>Retry</span>
                    </button>
                  </div>
                ) : testResults.length === 0 ? (
                  <div className="ncd-empty-box">
                    <Users
                      size={28}
                      className="mx-auto mb-2"
                      style={{ color: 'var(--cw-muted)' }}
                    />
                    <p className="text-xs sm:text-sm font-bold" style={{ color: 'var(--cw-text)' }}>
                      No attempts recorded for this test yet
                    </p>
                    <p className="text-xs mt-1" style={{ color: 'var(--cw-muted)' }}>
                      Share this test with your crew or on {GRAND_LINE_NAME} to see student rankings here.
                    </p>
                  </div>
                ) : (
                  <>
                  <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto_auto] gap-2">
                    <label className="min-w-0"><span className="sr-only">Search students</span><input type="search" value={resultSearch} onChange={(event) => setResultSearch(event.target.value)} placeholder="Search student name…" className="w-full min-h-[42px] rounded-xl px-3 text-sm bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--cw-text)]" /></label>
                    <label className="min-w-0"><span className="sr-only">Sort student results</span><select value={resultSort} onChange={(event) => setResultSort(event.target.value as 'rank' | 'score' | 'name')} className="w-full min-h-[42px] rounded-xl px-3 text-xs bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--cw-text)]"><option value="rank">Sort: Rank</option><option value="score">Sort: Highest score</option><option value="name">Sort: Student name</option></select></label>
                    <label className="min-w-0"><span className="sr-only">Filter result dates</span><select value={resultDateRange} onChange={(event) => setResultDateRange(event.target.value as 'all' | '7' | '30')} className="w-full min-h-[42px] rounded-xl px-3 text-xs bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--cw-text)]"><option value="all">All dates</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option></select></label>
                  </div>
                  <p className="text-[11px]" style={{ color: 'var(--cw-muted)' }}>Showing {filteredTestResults.length} of {testResults.length} submissions. Analytics and exports use this filtered set.</p>
                  {filteredTestResults.length === 0 ? (
                    <div className="ncd-empty-box" role="status"><Users size={24} className="mx-auto mb-2" style={{ color: 'var(--cw-muted)' }} /><p className="text-xs font-semibold" style={{ color: 'var(--cw-text)' }}>No matching submissions</p><p className="text-[11px] mt-1" style={{ color: 'var(--cw-muted)' }}>Try a different student name or date range.</p></div>
                  ) : (
                    <div className="space-y-2.5">
                    {filteredTestResults.map((r, index) => {
                      const rank = r.rank ?? index + 1;
                      const mins = Math.floor((r.timeTakenSeconds || 0) / 60);
                      const secs = (r.timeTakenSeconds || 0) % 60;
                      const uid = (r.studentUid || '').trim();
                      const liveProfile = uid ? profilesByUid[uid] : undefined;
                      const displayName =
                        (r.userName || r.studentName || liveProfile?.displayName || '').trim() ||
                        'Student';
                      const isCurrentUser = Boolean(user?.uid && uid && uid === user.uid);
                      const isSuperAdminActor =
                        Boolean(liveProfile?.isSuperAdmin) || isAdminAccount(uid, displayName);

                      return (
                        <div
                          key={r.id || `${rank}-${displayName}-${index}`}
                          className={`ncd-score-row min-h-[68px] flex items-center justify-between gap-3 ${
                            isCurrentUser ? 'ncd-score-row-me' : ''
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <span className={getRankSquareClass(rank)}>#{rank}</span>
                            <div className="w-[40px] h-[40px] rounded-full overflow-hidden shrink-0 flex items-center justify-center">
                              <BoardlyAvatar
                                uid={uid || `${rank}-${displayName}`}
                                name={displayName}
                                equippedAvatar={
                                  liveProfile?.equippedAvatar ||
                                  liveProfile?.equippedAvatarId ||
                                  liveProfile?.avatar ||
                                  r.userAvatar ||
                                  null
                                }
                                equippedFrameId={liveProfile?.equippedFrameId || null}
                                isSuperAdmin={isSuperAdminActor}
                                size={40}
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <p
                                  className="text-xs sm:text-sm font-bold truncate"
                                  style={{ color: 'var(--cw-text)' }}
                                >
                                  {displayName}
                                </p>
                                <UserBadges
                                  uid={uid}
                                  user={liveProfile as any}
                                  size="sm"
                                />
                                {isCurrentUser && (
                                  <span className="ncd-chip-red !py-0.5 !px-2 !text-[10px]">
                                    You
                                  </span>
                                )}
                              </div>
                              <p
                                className="text-[11px] tabular-nums truncate mt-0.5"
                                style={{ color: 'var(--cw-muted)' }}
                              >
                                Time: {mins > 0 ? `${mins}m ${secs}s` : `${secs}s`} · {r.percentage}% accuracy
                              </p>
                            </div>
                          </div>

                          <div className="text-right shrink-0 whitespace-nowrap tabular-nums pl-2">
                            <p
                              className="font-heading text-sm sm:text-base whitespace-nowrap"
                              style={{ color: 'var(--cw-text)' }}
                            >
                              {r.score}/{r.totalQuestions}
                            </p>
                            <p
                              className="text-[11px] font-bold whitespace-nowrap mt-0.5"
                              style={{ color: 'var(--cw-red-text)' }}
                            >
                              {r.percentage}%
                            </p>
                          </div>
                        </div>
                      );
                    })}
                    </div>
                  )}
                  </>
                )}
              </div>

              {!loadingResults && !resultsError && testResults.length > 0 && (
                <div className="ncd-card space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--cw-muted)' }}>TEST PERFORMANCE ANALYTICS</h3>
                      <p className="text-xs mt-1" style={{ color: 'var(--cw-muted)' }}>Calculated from submissions returned by the results service.</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={exportStudentResults} className="ncd-btn ncd-glass min-h-[40px] px-3 py-2 text-xs"><Download size={13} /><span>Student CSV</span></button>
                      <button type="button" onClick={exportQuestionAnalysis} disabled={resultQuestionMetrics.length === 0} className="ncd-btn ncd-glass min-h-[40px] px-3 py-2 text-xs disabled:opacity-50"><Download size={13} /><span>Question CSV</span></button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="ncd-stat-tile min-w-0"><span className="text-[11px]" style={{ color: 'var(--cw-muted)' }}>Average accuracy</span><p className="font-heading text-2xl mt-1 tabular-nums" style={{ color: 'var(--cw-text)' }}>{resultAveragePct}%</p></div>
                    <div className="ncd-stat-tile min-w-0"><span className="text-[11px]" style={{ color: 'var(--cw-muted)' }}>Submissions loaded</span><p className="font-heading text-2xl mt-1 tabular-nums" style={{ color: 'var(--cw-text)' }}>{filteredTestResults.length}</p></div>
                    <div className="ncd-stat-tile min-w-0"><span className="text-[11px]" style={{ color: 'var(--cw-muted)' }}>Recorded / reported attempts</span><p className="font-heading text-2xl mt-1 tabular-nums" style={{ color: 'var(--cw-text)' }}>{resultCompletionPct === null ? '—' : `${resultCompletionPct}%`}</p></div>
                    <div className="ncd-stat-tile min-w-0"><span className="text-[11px]" style={{ color: 'var(--cw-muted)' }}>Question-level data</span><p className="font-heading text-2xl mt-1 tabular-nums" style={{ color: 'var(--cw-text)' }}>{resultGradedAttemptCount}/{filteredTestResults.length}</p></div>
                  </div>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2"><div><h4 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--cw-muted)' }}>SUBMISSION TREND</h4><p className="text-[11px] mt-1" style={{ color: 'var(--cw-muted)' }}>Daily submissions and average accuracy from recorded timestamps.</p></div><span className="text-[10px] shrink-0" style={{ color: 'var(--cw-muted)' }}>Last {resultDateRange === 'all' ? '14' : resultDateRange} days</span></div>
                    <div className="flex gap-1.5 items-end min-h-[132px] overflow-x-auto pb-1" style={{ display: 'grid', gridTemplateColumns: `repeat(${resultTrend.length}, minmax(24px, 1fr))`, minWidth: `${resultTrend.length * 34}px` }} role="img" aria-label="Daily submission counts and average accuracy for the selected test">
                      {resultTrend.map((day) => {
                        const maxCount = Math.max(1, ...resultTrend.map((item) => item.count));
                        const height = day.count ? Math.max(8, Math.round((day.count / maxCount) * 78)) : 3;
                        return <div key={day.key} className="min-w-0 flex flex-col items-center justify-end gap-1 h-full"><span className="text-[9px] tabular-nums" style={{ color: 'var(--cw-muted)' }}>{day.count || ''}</span><div className="w-full rounded-t-md overflow-hidden flex items-end bg-[var(--surface-raised)]" style={{ height: 82 }}><div className="w-full rounded-t-md bg-[var(--cw-red-text)] transition-[height] duration-300" style={{ height: height }} title={day.count + ' submissions'} /></div><span className="text-[8px] sm:text-[9px] whitespace-nowrap" style={{ color: 'var(--cw-muted)' }}>{day.label}</span>{day.count > 0 && <span className="text-[8px] tabular-nums" style={{ color: 'var(--cw-muted)' }}>{day.average}%</span>}</div>;
                      })}
                    </div>
                  </div>
                  <div className="space-y-3">
                    <div><h4 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--cw-muted)' }}>MOST DIFFICULT QUESTIONS</h4><p className="text-[11px] mt-1" style={{ color: 'var(--cw-muted)' }}>Ranked by lowest observed accuracy across graded responses.</p></div>
                    {hardestQuestions.length === 0 ? (
                      <div className="ncd-empty-box"><BarChart3 size={24} className="mx-auto mb-2" style={{ color: 'var(--cw-muted)' }} /><p className="text-xs font-semibold" style={{ color: 'var(--cw-text)' }}>Question-level analysis is not available yet</p><p className="text-[11px] mt-1" style={{ color: 'var(--cw-muted)' }}>The results API must return graded question details. Student score summaries and CSV export remain available.</p></div>
                    ) : (
                      <div className="space-y-3">
                        {hardestQuestions.map((question) => (
                          <div key={question.key} className="space-y-1.5">
                            <div className="flex items-start justify-between gap-3"><p className="text-xs font-medium min-w-0 flex-1" style={{ color: 'var(--cw-text)' }}>Q{question.position}. {question.question}</p><span className="text-xs font-bold tabular-nums shrink-0" style={{ color: 'var(--cw-red-text)' }}>{question.accuracy}%</span></div>
                            <div className="h-2 rounded-full overflow-hidden bg-[var(--surface-raised)] border border-[var(--border)]"><div className="h-full rounded-full bg-[var(--cw-red-text)] transition-[width] duration-300" style={{ width: `${question.accuracy}%` }} /></div>
                            <p className="text-[10px] tabular-nums" style={{ color: 'var(--cw-muted)' }}>{question.correct} correct of {question.attempts} graded responses</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ── 7. TAB 3: MONTHLY GRANTS (UP TO 5,000 KOBANS/MONTH) ──────────────── */}
      {activeTab === 'grants' && (
        <div className="space-y-4">
          {loading ? (
            <LineLoader context="dashboard" variant="section" />
          ) : (
            <>
              <div className="ncd-card space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="ncd-chip-red w-fit mb-2">
                      <KobanIcon size={15} decorative />
                      <span>Monthly Koban Grants</span>
                    </div>
                    <h3 className="font-heading text-lg sm:text-xl break-words hyphens-none" style={{ color: 'var(--cw-text)' }}>
                      {grantSummary?.monthLabel || 'Current Month'} Allowance
                    </h3>
                    <p className="text-xs mt-1 break-words hyphens-none" style={{ color: 'var(--cw-muted)' }}>
                      Approved Boardly Examiners can earn up to {grantsMonthlyCap.toLocaleString()} Kobans per month for hosting live quizzes on {GRAND_LINE_NAME}. Enforced server-side.
                    </p>
                  </div>
                  <div className="text-left md:text-right shrink-0">
                    <div className="font-heading text-2xl tabular-nums whitespace-nowrap" style={{ color: 'var(--cw-text)' }}>
                      {grantsUsedThisMonth.toLocaleString()} / {grantsMonthlyCap.toLocaleString()}
                    </div>
                    <div className="text-[11px] font-semibold whitespace-nowrap" style={{ color: 'var(--cw-muted)' }}>
                      {grantsRemainingThisMonth.toLocaleString()} Kobans remaining this month
                    </div>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="w-full h-2.5 rounded-full overflow-hidden bg-[var(--surface-raised)] border border-[var(--border)]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[var(--accent)] to-amber-500 transition-all"
                    style={{
                      width: `${Math.min(100, Math.round((grantsUsedThisMonth / Math.max(1, grantsMonthlyCap)) * 100))}%`,
                    }}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <div className="ncd-stat-tile">
                    <span className="text-[11px]" style={{ color: 'var(--cw-muted)' }}>Monthly Cap</span>
                    <p className="font-heading text-lg mt-1 tabular-nums" style={{ color: 'var(--cw-text)' }}>
                      {grantsMonthlyCap.toLocaleString()} Kobans
                    </p>
                  </div>
                  <div className="ncd-stat-tile">
                    <span className="text-[11px]" style={{ color: 'var(--cw-muted)' }}>Earned This Month</span>
                    <p className="font-heading text-lg mt-1 tabular-nums text-[var(--success)]">
                      +{grantsUsedThisMonth.toLocaleString()} Kobans
                    </p>
                  </div>
                  <div className="ncd-stat-tile">
                    <span className="text-[11px]" style={{ color: 'var(--cw-muted)' }}>Lifetime Grants</span>
                    <p className="font-heading text-lg mt-1 tabular-nums" style={{ color: 'var(--cw-text)' }}>
                      {(grantSummary?.totalLifetime ?? 0).toLocaleString()} Kobans
                    </p>
                  </div>
                </div>
              </div>

              <div className="ncd-card space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4
                    className="text-xs font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--cw-muted)' }}
                  >
                    GRANT HISTORY
                  </h4>
                  <span className="text-xs tabular-nums" style={{ color: 'var(--cw-muted)' }}>
                    {(grantSummary?.history.length ?? 0)} {(grantSummary?.history.length ?? 0) === 1 ? 'grant' : 'grants'}
                  </span>
                </div>

                {!grantSummary || grantSummary.history.length === 0 ? (
                  <div className="ncd-empty-box">
                    <KobanIcon size={28} decorative className="mb-2" />
                    <p className="text-xs sm:text-sm font-bold" style={{ color: 'var(--cw-text)' }}>
                      No Koban grants issued yet
                    </p>
                    <p className="text-xs mt-1" style={{ color: 'var(--cw-muted)' }}>
                      Host live quizzes on {GRAND_LINE_NAME}. When an admin credits your monthly Boardly Examiner grant, it will appear here.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {grantSummary.history.map((g) => (
                      <div
                        key={g.id}
                        className="ncd-score-row flex items-center justify-between gap-3 min-w-0"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-xs sm:text-sm font-bold break-words hyphens-none [word-break:normal] line-clamp-2" style={{ color: 'var(--cw-text)' }}>
                            {g.reason}
                          </p>
                          <p className="text-[11px] tabular-nums mt-0.5 flex flex-wrap items-center gap-1.5" style={{ color: 'var(--cw-muted)' }}>
                            <span className="whitespace-nowrap">Month: {g.monthKey}</span>
                            <span aria-hidden="true">·</span>
                            <span className="whitespace-nowrap">
                              {new Date(g.createdAt).toLocaleDateString('en-PK', {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                              })}
                            </span>
                          </p>
                        </div>
                        <span className="font-heading text-sm sm:text-base text-[var(--success)] shrink-0 whitespace-nowrap tabular-nums">
                          +{g.amount.toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* ── CREATE / EDIT TEST MODAL (Full-screen sheet on mobile, portaled to body) ── */}
      {modalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            data-fullscreen-modal="true"
            className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            {/* Sibling dimmed/blurred backdrop */}
            <div
              onClick={() => !savingTest && setModalOpen(false)}
              className="fixed inset-0 z-0 bg-black/50 backdrop-blur-md cursor-pointer"
              aria-hidden="true"
            />
            <div
              className="ncd-root relative z-10 w-full h-[100dvh] max-h-[100dvh] sm:h-auto sm:max-h-[90dvh] sm:max-w-2xl sm:rounded-[28px] border flex flex-col overflow-hidden"
              style={{
                backgroundColor: 'var(--cw-card)',
                borderColor: 'var(--cw-line)',
              }}
            >
              {/* Modal Header */}
              <div
                className="sticky top-0 z-10 px-4 sm:px-6 py-4 border-b flex items-center justify-between gap-3 shrink-0"
                style={{
                  backgroundColor: 'var(--cw-card)',
                  borderColor: 'var(--cw-line)',
                }}
              >
                <div>
                  <h2
                    className="font-heading text-base sm:text-lg"
                    style={{ color: 'var(--cw-text)' }}
                  >
                    {editingTestId ? 'Edit Examiner Test' : 'Create & Publish Test'}
                  </h2>
                  <p className="text-xs" style={{ color: 'var(--cw-muted)' }}>
                    Configure test details and import questions
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => !savingTest && setModalOpen(false)}
                  {...getNcdPressHandlers()}
                  className="ncd-btn ncd-glass w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                  style={{ color: 'var(--cw-text)' }}
                >
                  <X size={16} />
                </button>
              </div>

              {/* Scrollable Body */}
              <form
                id="captain-create-test-form"
                onSubmit={handleSaveAndPublishTest}
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 pb-24 sm:pb-24 space-y-4"
              >
                <div>
                  <label
                    className="block text-xs font-bold mb-1.5"
                    style={{ color: 'var(--cw-text)' }}
                  >
                    Test Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. NUST NET-4 Physics High-Yield Mock #1"
                    className="ncd-input w-full px-4 py-2.5 text-xs sm:text-sm"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      className="block text-xs font-bold mb-1.5"
                      style={{ color: 'var(--cw-text)' }}
                    >
                      Subject
                    </label>
                    <select
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      className="ncd-input w-full px-4 py-2.5 text-xs sm:text-sm"
                    >
                      {SUBJECT_OPTIONS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      className="block text-xs font-bold mb-1.5"
                      style={{ color: 'var(--cw-text)' }}
                    >
                      <span className="inline-flex items-center gap-1">
                        <Clock size={12} />
                        Time per attempt (minutes)
                      </span>
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={durationMinutes}
                      onChange={(e) => setDurationMinutes(e.target.value.replace(/\D/g, ''))}
                      onBlur={() => {
                        const v = Math.max(5, Math.min(240, parseInt(durationMinutes, 10) || 20));
                        setDurationMinutes(String(v));
                      }}
                      className="ncd-input w-full px-4 py-2.5 text-xs sm:text-sm tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      className="block text-xs font-bold mb-1.5"
                      style={{ color: 'var(--cw-text)' }}
                    >
                      <span className="inline-flex items-center gap-1">
                        <Calendar size={12} />
                        Opens at (PKT, optional)
                      </span>
                    </label>
                    <input
                      type="datetime-local"
                      aria-label="Opens at (PKT, optional)"
                      disabled={savingTest || !canEditWindow}
                      value={startAtLocalPkt}
                      onChange={(e) => setStartAtLocalPkt(e.target.value)}
                      className="ncd-input w-full px-3 py-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="arena-editor-close-pkt" className="block text-xs font-bold mb-1.5"
                      style={{ color: 'var(--cw-text)' }}>
                      Closes at (PKT, optional)
                    </label>
                    <input id="arena-editor-close-pkt" type="datetime-local" value={endAtLocalPkt}
                      disabled={savingTest || !canEditWindow}
                      aria-describedby="arena-editor-close-help"
                      onChange={(e) => setEndAtLocalPkt(e.target.value)}
                      className="ncd-input w-full px-3 py-2.5 text-xs"
                    />
                    <p id="arena-editor-close-help" className="mt-1 text-xs text-[var(--text-muted)]">
                      {canEditWindow
                        ? 'Stops new attempts and locks answers at this time, even if the attempt timer has time left.'
                        : 'Use Schedule & Status to edit an overridden schedule, with the required access.'}
                    </p>
                  </div>

                  <div>
                    <label
                      className="block text-xs font-bold mb-1.5"
                      style={{ color: 'var(--cw-text)' }}
                    >
                      Max Questions
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={targetQuestionCount}
                      onChange={(e) => setTargetQuestionCount(e.target.value.replace(/\D/g, ''))}
                      onBlur={() =>
                        setTargetQuestionCount(String(clampQuestionCount(targetQuestionCount)))
                      }
                      className="ncd-input w-full px-4 py-2.5 text-xs sm:text-sm tabular-nums"
                    />
                  </div>

                  <div>
                    <label
                      className="block text-xs font-bold mb-1.5"
                      style={{ color: 'var(--cw-text)' }}
                    >
                      Visibility
                    </label>
                    <div
                      className="grid grid-cols-2 gap-1.5 p-1 rounded-[18px] border"
                      style={{
                        backgroundColor: 'var(--cw-card2)',
                        borderColor: 'var(--cw-line)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setVisibility('public')}
                        {...getNcdPressHandlers()}
                        className={`ncd-btn py-1.5 text-xs ${
                          visibility === 'public' ? 'ncd-glass-red' : ''
                        }`}
                        style={{
                          color: visibility === 'public' ? '#ffffff' : 'var(--cw-muted)',
                        }}
                      >
                        <Globe size={12} />
                        <span>Public</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setVisibility('private')}
                        {...getNcdPressHandlers()}
                        className={`ncd-btn py-1.5 text-xs ${
                          visibility === 'private' ? 'ncd-glass-red' : ''
                        }`}
                        style={{
                          color: visibility === 'private' ? '#ffffff' : 'var(--cw-muted)',
                        }}
                      >
                        <Lock size={12} />
                        <span>Private</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Quick Add Question inline builder */}
                <div
                  className="pt-3 border-t space-y-2.5"
                  style={{ borderColor: 'var(--cw-line)' }}
                >
                  <label className="block text-xs font-bold" style={{ color: 'var(--cw-text)' }}>
                    Quick Add Question (or import CSV below)
                  </label>
                  <input
                    type="text"
                    value={draftQ}
                    onChange={(e) => setDraftQ(e.target.value)}
                    placeholder="Question prompt..."
                    className="ncd-input w-full px-3.5 py-2 text-xs"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={draftOptA}
                      onChange={(e) => setDraftOptA(e.target.value)}
                      placeholder="Option A"
                      className="ncd-input w-full px-3 py-2 text-xs"
                    />
                    <input
                      type="text"
                      value={draftOptB}
                      onChange={(e) => setDraftOptB(e.target.value)}
                      placeholder="Option B"
                      className="ncd-input w-full px-3 py-2 text-xs"
                    />
                    <input
                      type="text"
                      value={draftOptC}
                      onChange={(e) => setDraftOptC(e.target.value)}
                      placeholder="Option C"
                      className="ncd-input w-full px-3 py-2 text-xs"
                    />
                    <input
                      type="text"
                      value={draftOptD}
                      onChange={(e) => setDraftOptD(e.target.value)}
                      placeholder="Option D"
                      className="ncd-input w-full px-3 py-2 text-xs"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 text-xs">
                      <span style={{ color: 'var(--cw-muted)' }}>Correct:</span>
                      {(['A', 'B', 'C', 'D'] as const).map((ltr, idx) => (
                        <button
                          key={ltr}
                          type="button"
                          onClick={() => setDraftCorrect(idx)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                            draftCorrect === idx ? 'ncd-glass-red text-white' : 'ncd-glass'
                          }`}
                        >
                          {ltr}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={handleAddDraftQuestion}
                      className="ncd-btn ncd-glass px-3.5 py-1.5 text-xs"
                      style={{ color: 'var(--cw-text)' }}
                    >
                      <Plus size={13} />
                      <span>Add Question</span>
                    </button>
                  </div>
                </div>

                {/* CSV Upload or Paste */}
                <div className="space-y-2.5 pt-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      className="block text-xs font-bold"
                      style={{ color: 'var(--cw-text)' }}
                    >
                      Upload or Paste Questions (CSV)
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleDownloadSampleCsv}
                        {...getNcdPressHandlers()}
                        className="ncd-btn ncd-glass px-3 py-1.5 text-[11px]"
                        style={{ color: 'var(--cw-text)' }}
                      >
                        <Download size={12} />
                        <span>Template</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        {...getNcdPressHandlers()}
                        className="ncd-btn ncd-glass-red px-3 py-1.5 text-[11px]"
                      >
                        <Upload size={12} />
                        <span>Choose File</span>
                      </button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".csv,text/csv,text/plain"
                        onChange={handleCsvFileUpload}
                        className="hidden"
                      />
                    </div>
                  </div>

                  <textarea
                    rows={5}
                    value={csvText}
                    onChange={(e) => setCsvText(e.target.value)}
                    placeholder={`question,optionA,optionB,optionC,optionD,correctOption,explanation\n"What is the SI unit of force?","Joule","Newton","Watt","Pascal","B","F = ma is measured in Newtons."`}
                    className="ncd-input w-full px-4 py-2.5 text-xs font-mono"
                  />

                  {/* "X questions parsed" status banner */}
                  <div className="ncd-score-row flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CheckCircle2
                        size={16}
                        className="shrink-0"
                        style={{
                          color:
                            parsedQuestions.length > 0
                              ? 'var(--cw-green)'
                              : 'var(--cw-muted)',
                        }}
                      />
                      <span
                        className="text-xs font-bold tabular-nums"
                        style={{ color: 'var(--cw-text)' }}
                      >
                        {parsedQuestions.length} {parsedQuestions.length === 1 ? 'question' : 'questions'} parsed
                      </span>
                    </div>
                    {parseErrors.length > 0 && (
                      <span
                        className="text-[11px] font-semibold flex items-center gap-1"
                        style={{ color: 'var(--cw-gold)' }}
                      >
                        <AlertCircle size={13} />
                        {parseErrors.length} row issue{parseErrors.length === 1 ? '' : 's'}
                      </span>
                    )}
                  </div>

                  {parseErrors.length > 0 && (
                    <div className="ncd-score-row text-[11px] space-y-1 max-h-28 overflow-y-auto" style={{ color: 'var(--cw-gold)' }}>
                      {parseErrors.slice(0, 5).map((err, i) => (
                        <p key={i}>• {err}</p>
                      ))}
                    </div>
                  )}

                  {submitError && (
                    <div
                      className="ncd-score-row ncd-score-row-me text-xs flex items-start gap-2"
                      style={{ color: 'var(--cw-red-text)' }}
                    >
                      <AlertCircle size={15} className="shrink-0 mt-0.5" />
                      <span className="break-words">{submitError}</span>
                    </div>
                  )}
                </div>
              </form>

              {/* Sticky Safe-Area Footer */}
              <div
                className="sticky bottom-0 z-10 px-4 sm:px-6 pt-3 border-t flex items-center justify-end gap-2.5 shrink-0"
                style={{
                  backgroundColor: 'var(--cw-card)',
                  borderColor: 'var(--cw-line)',
                  paddingBottom: 'max(16px, calc(16px + env(safe-area-inset-bottom, 0px)))',
                }}
              >
                <button
                  type="button"
                  disabled={savingTest}
                  {...getNcdPressHandlers(savingTest)}
                  onClick={() => setModalOpen(false)}
                  className="ncd-btn ncd-glass min-h-[44px] px-5 py-2.5 text-xs sm:text-sm"
                  style={{ color: 'var(--cw-text)' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  form="captain-create-test-form"
                  disabled={savingTest || parsedQuestions.length === 0}
                  {...getNcdPressHandlers(savingTest || parsedQuestions.length === 0)}
                  className="ncd-btn ncd-glass-red relative overflow-hidden min-h-[44px] px-5 py-2.5 text-xs sm:text-sm"
                >
                  <CheckCircle2 size={15} className="shrink-0" />
                  <span>
                    {savingTest
                      ? 'Saving...'
                      : editingTestId
                      ? 'Save Changes'
                      : 'Create & Publish Test'}
                  </span>
                  {savingTest && <ButtonLineLoader />}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* ── DELETE CONFIRMATION MODAL ────────────────────────────────────────── */}
      {deleteConfirmTest &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            data-fullscreen-modal="true"
            className="fixed inset-0 z-[200] flex items-center justify-center p-4"
          >
            <div
              onClick={() => !deletingTestId && setDeleteConfirmTest(null)}
              className="fixed inset-0 z-0 bg-black/50 backdrop-blur-md cursor-pointer"
              aria-hidden="true"
            />
            <div className="ncd-root ncd-card relative z-10 w-full max-w-md space-y-4">
              <div className="flex items-start gap-3">
                <div className="ncd-stat-icon-badge !w-10 !h-10 !rounded-xl shrink-0">
                  <ShieldAlert size={20} />
                </div>
                <div>
                  <h3 className="font-heading text-base" style={{ color: 'var(--cw-text)' }}>
                    Delete Test?
                  </h3>
                  <p className="text-xs mt-1" style={{ color: 'var(--cw-muted)' }}>
                    Are you sure you want to delete{' '}
                    <strong style={{ color: 'var(--cw-text)' }}>{deleteConfirmTest.title}</strong>? This will also remove all questions and student results for this test.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={Boolean(deletingTestId)}
                  {...getNcdPressHandlers(Boolean(deletingTestId))}
                  onClick={() => setDeleteConfirmTest(null)}
                  className="ncd-btn ncd-glass min-h-[42px] px-4 py-2 text-xs"
                  style={{ color: 'var(--cw-text)' }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={Boolean(deletingTestId)}
                  {...getNcdPressHandlers(Boolean(deletingTestId))}
                  onClick={handleConfirmDeleteTest}
                  className="ncd-btn ncd-glass-red relative overflow-hidden min-h-[42px] px-4 py-2 text-xs"
                >
                  <Trash2 size={14} />
                  <span>{deletingTestId ? 'Deleting...' : 'Delete Permanently'}</span>
                  {Boolean(deletingTestId) && <ButtonLineLoader />}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

export default AmbassadorDashboardPage;
