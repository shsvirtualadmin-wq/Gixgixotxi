import { trackStreakBatch } from '@/services/boardlyStreakService';
import { chapterStudyHref } from '@/utils/chapterStudy';
import { Link } from 'react-router-dom';
import {PracticeKit} from '@/components/settings/customize/StudyKit';
import { selectPracticeUniversityBank } from '@/utils/practiceUniversityBank';
import { fetchCombinedPracticePool, drawCombinedPractice } from '@/services/combinedPracticeDraw';
import { combinedPracticeSubjects, type PracticeSource } from '@/utils/combinedPractice';
import { getUniversityPapers, resolveUniversityPaper, restrictPaperTopics, type PaperBankSubject } from '@/constants/universityTracks';
import { drawUniversityPaper } from '@/services/universityPaperDraw';
import { UniversityPaperPicker } from '@/components/test/UniversityPaperPicker';
import { accessiblePracticeCount } from '@/utils/linkedPracticeBanks';
import { LinkedPracticePanel } from '@/components/test/LinkedPracticePanel';
import { useState, useEffect, useMemo, useRef, memo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useUserProfile } from '@/hooks/useUserProfile';
import { collection, doc, getDoc, getDocs, query, where, limit, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { Card } from '@/components/ui/Card';
import { LineLoader, ButtonLineLoader } from '@/components/ui/LineLoader';
import {
  Zap,
  BookOpen,
  Target,
  Clock,
  ArrowRight,
  AlertTriangle,
  Check,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  X,
  Sliders,
  Sparkles,
  Layers,
  Flag,
} from 'lucide-react';
import {
  fetchUniversities,
  fetchUniversityTopics,
  submitMcqReport,
} from '@/services/universityMcqService';
import {
  DEFAULT_D1_UNIVERSITIES,
  type D1UniversityRow,
  type D1McqRow,
} from '@/constants/d1Universities';
import { UniversityLogoBox } from '@/components/ui/UniversityLogoBox';
import { MathText } from '@/components/ui/MathText';
import { repairSplitOrGarbledMcqOptions } from '@/lib/math';
import { getPKTDateKey, usePKTDate } from '@/hooks/usePKTDate';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { getDailyTestLimitForPlan } from '@/constants/limits';
import {
  startTestSessionWithLimit,
  fetchDailyUsageFromServer,
  getLocalDailyTestsUsed,
  DailyTestLimitError,
} from '@/services/testLimits';
import { DailyLimitBlockedSheet } from '@/components/test/DailyLimitBlockedSheet';
import { DashboardErrorBoundary } from '@/components/dashboard/DashboardErrorBoundary';
import { AdSlot } from '@/components/AdSlot';
import { isQuotaExhaustedError } from '@/utils/quota';

import {
  getAllSubjects,
  formatSubjectName,
  isSubjectPoolSupported,
  getSubjectPoolCollection,
} from '@/constants/taxonomy';
import {
  getSectionCriteria,
} from '@/constants/universityCriteria';
import {
  USE_FIRESTORE_QUESTION_READER,
  getMultiSourceQuestionCounts,
} from '@/services/multiSourceQuestionBank';

import { useLanguage } from '@/contexts/LanguageContext';
import { PracticePickerLayer } from './PracticePickerLayer';
import { resolvePracticeMode, selectPracticeModeInSearch, type PracticeMode } from '@/utils/practiceMode';
import './practicePageLayout.css';

const PKTMidnightCountdown = memo(function PKTMidnightCountdown() {
  const { t } = useLanguage();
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

      setTimeToMidnight(
        `${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`
      );
    }

    updateCountdown();
    const interval = setInterval(updateCountdown, 30000);
    return () => clearInterval(interval);
  }, []);

  return <span className="ltr-nums">{timeToMidnight || t('common.loading')}</span>;
});

export function PracticePage() {
  const { user, university } = useUserProfile();
  const { t, formatNumber } = useLanguage();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const allTaxonomySubjects = useMemo(() => getAllSubjects(), []);
  const urlUniversity = searchParams.get('university');
  const urlSubject = searchParams.get('subject');
  const initialChapterSlug = searchParams.get('chapter') || searchParams.get('topic') || '';

  const [selectedUniversity, setSelectedUniversityState] = useState(
    urlUniversity || university || 'FAST-NUCES'
  );
  const { mode: practiceMode, openLegacyDrill } = resolvePracticeMode(searchParams);

  const selectPracticeMode = (mode: PracticeMode) => {
    if (mode === practiceMode) return;
    setLaunchError(null);
    setSearchParams(selectPracticeModeInSearch(searchParams, mode), { replace: true });
  };

  // Targeted Chapter Drill Modal State (4-step flow)
  const [drillModalOpen, setDrillModalOpen] = useState(openLegacyDrill);
  const [drillStep, setDrillStep] = useState<1 | 2 | 3 | 4>(urlSubject ? 2 : 1);
  const [drillSubject, setDrillSubject] = useState(urlSubject || 'mathematics');
  const [drillChapters, setDrillChapters] = useState<string[]>(initialChapterSlug ? [initialChapterSlug] : []);
  const [drillCount, setDrillCount] = useState<number>(20);
  const [drillDifficulty, setDrillDifficulty] = useState<'easy' | 'medium' | 'hard' | 'mixed'>('medium');

  const setSelectedUniversity = (nextUni: string) => {
    setSelectedUniversityState(nextUni);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('university', nextUni);
    if (nextUni !== urlUniversity) {
      nextParams.delete('paper');
      nextParams.delete('topicScope');
    }
    setSearchParams(nextParams, { replace: true });
  };

  const [launching, setLaunching] = useState(false);
  const [launchingType, setLaunchingType] = useState<'sprint' | 'drill' | null>(null);
  const [launchStatus, setLaunchStatus] = useState<string | null>(null);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [todayAttempts, setTodayAttempts] = useState(0);
  const [blockedSheetOpen, setBlockedSheetOpen] = useState(false);
  const errorBannerRef = useRef<HTMLDivElement | null>(null);
  const launchTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    return () => {
      if (launchTimeoutRef.current) clearTimeout(launchTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    if (urlUniversity) {
      setSelectedUniversityState(urlUniversity);
    } else if (university) {
      setSelectedUniversityState(university);
    }
  }, [university, urlUniversity]);

  useEffect(() => {
    if (launchError && errorBannerRef.current) {
      errorBannerRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [launchError]);

  const effectivePlan = useEffectivePlan();
  const dailyTestLimit = getDailyTestLimitForPlan(effectivePlan.plan);
  const testsLeft = formatNumber(Math.max(0, dailyTestLimit - todayAttempts));

  const usageDateKey = usePKTDate();
  // Fetch today's usage from Server + read-only Firestore usage doc (request.auth.uid == user.uid)
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const dateKey = usageDateKey;
    const localCount = getLocalDailyTestsUsed(user.uid, dateKey);
    setTodayAttempts(localCount);
    fetchDailyUsageFromServer(user.uid)
      .then((serverUsage) => {
        if (!cancelled && dateKey === getPKTDateKey() && serverUsage?.dateKey === dateKey) setTodayAttempts(serverUsage.testsStarted);
      })
      .catch((err) => {
        if (import.meta.env.DEV) {
          console.warn('[PracticePage] Practice usage fetch notice:', err);
        }
      });
    return () => { cancelled = true; };
  }, [user, usageDateKey]);

  // Selected University Criteria

  const drillMarking = getSectionCriteria(
    selectedUniversity === 'Any' ? 'FAST-NUCES' : selectedUniversity, drillSubject
  );

  // ── Cloudflare D1 University Subject & Topic Browser State (Zero Firebase) ──
  const [d1Universities, setD1Universities] = useState<D1UniversityRow[]>(DEFAULT_D1_UNIVERSITIES);
  const [topicsSnapshot, setTopicsSnapshot] = useState<{ bankId: string; subjects: PaperBankSubject[]; pool: PracticeSource[]; full: boolean }>();
  const [subjectFilter, setSubjectFilter] = useState<{ scope: string; subject: string }>();
  const [separateBankId, setSeparateBankId] = useState<string>();
  const [allBanksOpen, setAllBanksOpen] = useState(false);
  const [topicsOpen, setTopicsOpen] = useState(() => searchParams.get('browse') === '1');
  const openBank = (slug: string) => {
    setSelectedUniversity(slug);
    setSubjectFilter(undefined);
    setTopicsOpen(false);
  };
  const [d1LoadingTopics, setD1LoadingTopics] = useState<boolean>(false);
  const [bankTopicError, setBankTopicError] = useState(false);
  const [bankTopicRetry, setBankTopicRetry] = useState(0);

  // Interactive D1 Practice Session State
  const [d1PracticeOpen, setD1PracticeOpen] = useState<boolean>(false);
  const [d1PracticeTitle, setD1PracticeTitle] = useState<string>('');
  const [d1PracticeMcqs, setD1PracticeMcqs] = useState<D1McqRow[]>([]);
  const [d1PracticeIndex, setD1PracticeIndex] = useState<number>(0);
  const [d1SelectedAnswers, setD1SelectedAnswers] = useState<Record<string, 'A' | 'B' | 'C' | 'D'>>({});
  const [d1LoadingPractice, setD1LoadingPractice] = useState<boolean>(false);
  const [d1ReportToast, setD1ReportToast] = useState<string | null>(null);

  const activeD1Uni = useMemo(() => {
    const safeList = Array.isArray(d1Universities) ? d1Universities : DEFAULT_D1_UNIVERSITIES;
    return selectPracticeUniversityBank(safeList, urlUniversity, selectedUniversity);
  }, [d1Universities, urlUniversity, selectedUniversity]);

  const bankPapers = getUniversityPapers(activeD1Uni);
  const requestedPaper = urlUniversity ? searchParams.get('paper') : null;
  const selectedPaper = resolveUniversityPaper(activeD1Uni, requestedPaper);
  const selectedPaperId = selectedPaper?.id ?? '';
  const d1SubjectsTree = useMemo(() => topicsSnapshot && topicsSnapshot.bankId === activeD1Uni?.id ? topicsSnapshot.subjects : [], [topicsSnapshot, activeD1Uni?.id]);
  const topicScope = searchParams.get('topicScope');
  // Bank totals include all imported subjects, even those outside a timed paper.
  // The stream view uses its own count, and the full bank remains one tap away.
  const paperTopics = selectedPaper !== null && (topicScope === 'paper' || (topicScope !== 'bank' && Boolean(requestedPaper)));
  const fullPractice = practiceMode === 'quick' && !paperTopics;
  const inventoryReady = !!topicsSnapshot && topicsSnapshot.bankId === activeD1Uni?.id && topicsSnapshot.full === fullPractice;
  const practicePool = inventoryReady && fullPractice ? topicsSnapshot.pool : undefined;
  const scopedBankSubjects = useMemo(() => {
    if (paperTopics) return restrictPaperTopics(selectedPaper, d1SubjectsTree);
    return practicePool?.length ? combinedPracticeSubjects(practicePool) : d1SubjectsTree;
  }, [paperTopics, selectedPaper, d1SubjectsTree, practicePool]);

  const visibleTopicTotal = scopedBankSubjects.reduce((sum, row) => sum + row.total, 0);
  const topicFilterKey = JSON.stringify([activeD1Uni?.id, paperTopics ? selectedPaperId : 'bank']);
  const fromStudy = searchParams.get('studySubject');
  const d1SelectedSubject = subjectFilter?.scope === topicFilterKey &&
    (subjectFilter.subject === 'all' || scopedBankSubjects.some(({ subject }) => subject === subjectFilter.subject))
    ? subjectFilter.subject
    : !subjectFilter && topicsOpen && fromStudy && scopedBankSubjects.some(({ subject }) => subject === fromStudy) ? fromStudy : 'all';
  const setD1SelectedSubject = (subject: string) => setSubjectFilter({ scope: topicFilterKey, subject });
  const changeTopicScope = (scope: 'bank' | 'paper') => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('topicScope', scope);
    setSubjectFilter(undefined);
    setSearchParams(nextParams, { replace: true });
  };
  const selectPaper = (id: string) => {
    if (!activeD1Uni || (id && !bankPapers.some((paper) => paper.id === id))) return;
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('university', activeD1Uni.slug || activeD1Uni.id);
    if (id) nextParams.set('paper', id);
    else nextParams.delete('paper');
    nextParams.delete('topicScope');
    setSearchParams(nextParams, { replace: true });
    setSubjectFilter(undefined);
    setLaunchError(null);
  };

  const otherD1Universities = d1Universities.filter((bank) => bank.id !== activeD1Uni?.id);
  const visibleOtherBanks = allBanksOpen ? otherD1Universities : otherD1Universities.slice(0, 1);

  const [universitiesError, setUniversitiesError] = useState<string | null>(null);
  const [universitiesRetryKey, setUniversitiesRetryKey] = useState(0);

  useEffect(() => {
    let mounted = true;
    const loadList = (force = false) => {
      setUniversitiesError(null);
      fetchUniversities(force)
        .then((list) => {
          if (mounted && Array.isArray(list) && list.length > 0) {
            setD1Universities(list);
          }
        })
        .catch((err: any) => {
          if (mounted) {
            setUniversitiesError(
              err?.message || 'Could not load university question banks. Please retry.'
            );
          }
        });
    };
    loadList(true);
    let lastResume = Date.now();
    const refreshOnResume = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastResume >= 15_000) {
        lastResume = Date.now();
        loadList(true);
      }
    };
    document.addEventListener('visibilitychange', refreshOnResume);
    window.addEventListener('focus', refreshOnResume);
    const handleUnisUpdated = () => loadList(true);
    window.addEventListener('boardly-universities-updated', handleUnisUpdated);
    return () => {
      mounted = false;
      window.removeEventListener('boardly-universities-updated', handleUnisUpdated);
      document.removeEventListener('visibilitychange', refreshOnResume);
      window.removeEventListener('focus', refreshOnResume);
    };
  }, [universitiesRetryKey]);

  useEffect(() => {
    if (!activeD1Uni) return;
    let mounted = true;
    setD1LoadingTopics(true);
    setBankTopicError(false);
    fetchUniversityTopics(activeD1Uni.id)
      .then(async (res) => {
        if (res.storageComplete === false || (activeD1Uni.mcq_count > 0 && !res.subjects.some(s => s.total > 0))) throw new Error("Question inventory unavailable");
        if (!mounted) return;
        const pool = fullPractice
          ? await fetchCombinedPracticePool(activeD1Uni, res.subjects, d1Universities)
          : [];
        if (fullPractice && accessiblePracticeCount(activeD1Uni) > activeD1Uni.mcq_count && pool.length < 2) {
          throw new Error('Linked question inventory unavailable');
        }
        if (mounted) {
          setTopicsSnapshot({ bankId: activeD1Uni.id, subjects: res.subjects, pool, full: fullPractice });
          setD1LoadingTopics(false);
        }
      })
      .catch(() => {
        if (mounted) {
          setTopicsSnapshot(undefined);
          setBankTopicError(true);
          setD1LoadingTopics(false);
        }
      });
    return () => {
      mounted = false;
    };
  }, [activeD1Uni, bankTopicRetry, d1Universities, fullPractice]);

  const drillTopics = d1SubjectsTree.find(s => s.subject.toLowerCase().replace(/[-_]/g, ' ') === drillSubject.toLowerCase().replace(/[-_]/g, ' '))?.topics || [];
  const focusTopic=searchParams.get('topic')?.trim();
  const focusSubject=searchParams.get('focusSubject')?.trim();
  const focusBank=scopedBankSubjects.find(s=>s.subject.toLowerCase()===focusSubject?.toLowerCase());
  const matchTopic=focusBank?.topics?.find(t=>t.topic.toLowerCase()===focusTopic?.toLowerCase() && t.count>0);
  const startD1UniversityPractice = async (opts: { subject?: string; topic?: string; label: string }) => {
    if (!activeD1Uni || d1LoadingTopics || bankTopicError || d1LoadingPractice || !inventoryReady || (!fullPractice && !opts.subject && bankPapers.length && !selectedPaper)) return;
    setD1LoadingPractice(true);
    setLaunchError(null);
    try {
      const filters = {
        subject: opts.subject,
        topic: opts.topic,
        cap: 50,
        includeAnswers: true,
      };
      const list = practicePool?.length
        ? await drawCombinedPractice(practicePool, filters)
        : await drawUniversityPaper(activeD1Uni.id, opts.subject ? null : selectedPaper, {
            ...filters, allowNativeMixed: bankPapers.length === 0, inventory: d1SubjectsTree,
          });
      if (list.length === 0) {
        setLaunchError(t('dashboard.noMcqsForFilter'));
        return;
      }
      setD1PracticeTitle(`${activeD1Uni.name} · ${opts.label}`);
      setD1PracticeMcqs(list);
      setD1PracticeIndex(0);
      setD1SelectedAnswers({});
      setD1PracticeOpen(true);
    } catch (err) {
      // A distinct-question shortfall is actionable; don't hide it behind
      // a generic error or open a smaller session than the selected plan.
      setLaunchError(err instanceof Error && /^Loaded \d+ of \d+ distinct questions/.test(err.message)
        ? err.message : t('common.somethingWrong'));
    } finally {
      setD1LoadingPractice(false);
    }
  };

  // Launch test handler
  const launchTest = async (
    type: 'sprint' | 'drill',
    customConfig?: {
      subject?: string;
      chapters?: string[];
      count?: number;
      difficulty?: 'easy' | 'medium' | 'hard' | 'mixed';
    }
  ) => {
    if (!user) {
      setLaunchError(t('auth.signInToContinue'));
      return;
    }
    if (launching) return;

    setLaunching(true);
    setLaunchingType(type);
    setLaunchError(null);
    setLaunchStatus(t('dashboard.preparingTest'));

    // 15-second safety timeout
    if (launchTimeoutRef.current) clearTimeout(launchTimeoutRef.current);
    let timedOut = false;
    launchTimeoutRef.current = setTimeout(() => {
      timedOut = true;
      setLaunching(false);
      setLaunchingType(null);
      setLaunchStatus(null);
      setLaunchError(t('common.networkError'));
    }, 15000);

    let count = 10;
    let duration = 600; // 10 mins
    let title = '10-Minute Sprint';
    let subjectSlugToUse = 'mathematics';
    let targetChapterSlug = 'general';
    const targetUni = type === 'sprint' ? 'Standard Sprint' : (selectedUniversity === 'Any' ? 'FAST-NUCES' : selectedUniversity);

    if (type === 'drill') {
      subjectSlugToUse = customConfig?.subject || drillSubject;
      targetChapterSlug = customConfig?.chapters?.[0] || drillChapters[0] || 'all';
      count = customConfig?.count || drillCount || 20;
      if ((customConfig?.chapters ?? drillChapters).length > count) {
        clearTimeout(launchTimeoutRef.current!); setLaunching(false); setLaunchingType(null); setLaunchStatus(null); setLaunchError('Select fewer chapters or more questions.'); return;
      }
      duration = count * 60; // 1 min per MCQ
      title = `${formatSubjectName(subjectSlugToUse)} Drill`;
    }

    const newAttemptRef = doc(collection(db, 'attempts'));
    const attemptId = newAttemptRef.id;

    const topicKey = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const savedChapters = type === 'drill' ? (customConfig?.chapters ?? drillChapters).map(chapter => drillTopics.find(row=>topicKey(row.topic)===topicKey(chapter))?.topic ?? chapter) : [];
    const attemptPayload = {
      id: attemptId,
      userId: user.uid,
      uid: user.uid,
      status: 'preparing' as const,
      mode: type,
      title,
      university: targetUni,
      subject: subjectSlugToUse,
      chapter: savedChapters[0] || targetChapterSlug,
      chapters: savedChapters,
      totalQuestions: count,
      durationSeconds: duration,
      timed: true,
      difficulty: type === 'drill' ? customConfig?.difficulty || drillDifficulty : 'mixed',
      createdAt: serverTimestamp(),
      quotaPending: true,
    };

    try {
      const limitRes = await startTestSessionWithLimit({
        uid: user.uid,
        userEmail: user.email,
        planTier: effectivePlan.plan,
        isSuperAdmin: effectivePlan.isSuperAdmin,
        attemptPayload,
        customAttemptId: attemptId,
        deferUntilReady: true,
      });

      if (typeof limitRes.testsStarted === 'number') {
        setTodayAttempts(limitRes.testsStarted);
      }

      if (timedOut) return;
      if (launchTimeoutRef.current) clearTimeout(launchTimeoutRef.current);

      navigate(`/test/${attemptId}`, { state: { attempt: attemptPayload } });
    } catch (startErr: unknown) {
      if (launchTimeoutRef.current) clearTimeout(launchTimeoutRef.current);
      setLaunching(false);
      setLaunchingType(null);
      setLaunchStatus(null);

      if (
        startErr instanceof DailyTestLimitError ||
        (startErr as { code?: string })?.code === 'DAILY_TESTS_LIMIT_EXCEEDED'
      ) {
        if (!effectivePlan.isSuperAdmin) {
          setTodayAttempts((prev) => Math.max(prev, dailyTestLimit));
          setBlockedSheetOpen(true);
        }
        return;
      }

      if (isQuotaExhaustedError(startErr)) {
        setLaunchError('Daily database limit reached, try again later.');
        return;
      }

      const msg = (startErr as { message?: string })?.message;
      if (msg && msg.includes('Not enough questions yet')) {
        setLaunchError(msg);
        return;
      }

      setLaunchError(t('common.networkError'));
    }
  };

  return (
    <DashboardErrorBoundary fallbackTitle={t('common.somethingWrong')}>
      <div className="practice-page w-full min-w-0 flex flex-col gap-5 pb-8">
        <PracticeKit uid={user?.uid} topic={searchParams.get("topic")} />
        <Link to="/dashboard/topic-mastery" className="practice-outline"><BookOpen size={16}/> Topic Mastery · Pro &amp; Max</Link>
        {focusTopic && focusSubject && (d1LoadingTopics ? <p>Checking available questions…</p> :
          matchTopic && focusBank ? <button className="rounded-xl bg-red-600 text-white p-3" disabled={d1LoadingPractice}
            onClick={()=>void startD1UniversityPractice({subject:focusBank.subject,topic:matchTopic.topic,label:matchTopic.topic})}>
            Practise {matchTopic.topic}</button> :
          <p className="text-sm">{bankPapers.length && !selectedPaper ? 'Select a paper to check this topic.' : 'No exact match in this bank. Choose a different paper or browse related topics.'}</p>)}
        {/* ── Top Header Banner ── */}
        <header className="practice-intro">
          <div className="practice-intro-inner">
            <div className="min-w-0 flex-1 text-start">
              <span className="practice-eyebrow">{t('nav.dashboard')} / {t('nav.practice')}</span>
              <h1
                className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text)] mt-2"
                style={{ fontFamily: 'var(--font-heading)', letterSpacing: '-0.02em' }}
              >
                {t('dashboard.startPractice')}
              </h1>
              <p data-boardly-motion-lead className="text-xs sm:text-sm text-[var(--muted)] mt-1">
                Choose a quick session, a full mock, or a focused chapter drill.
              </p>
            </div>

            <div className="practice-limit-strip">
              <div>
                <div className="text-[10px] uppercase font-semibold text-[var(--muted)] tracking-wider">
                  {t('dashboard.dailyLimits')}
                </div>
                <div className="font-heading text-2xl sm:text-3xl font-bold text-[var(--text)] mt-0.5 ltr-nums">
                  {testsLeft}
                </div>
              </div>

              <div>
                <div className="text-[10px] uppercase font-semibold text-[var(--muted)] tracking-wider flex items-center gap-1">
                  <Clock size={12} className="text-[var(--red)]" />
                  <span>{t('settings.resetsAtMidnight')}</span>
                </div>
                <div className="font-heading text-sm sm:text-base font-bold text-[var(--text)] mt-0.5">
                  <PKTMidnightCountdown />
                </div>
              </div>
            </div>
          </div>
        </header>

        <div className="practice-mode-switch" role="group" aria-label="Practice mode">
          {([
            ['quick', t('dashboard.quickPractice'), Zap],
            ['mock', t('dashboard.fullMock'), BookOpen],
            ['drill', t('dashboard.chapterDrill'), Target],
          ] as const).map(([mode, label, Icon]) => (
            <button
              key={mode}
              type="button"
              aria-pressed={practiceMode === mode}
              aria-controls="practice-mode-content"
              onClick={() => selectPracticeMode(mode)}
            >
              <Icon size={17} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* ── Launch Status Bar ── */}
        {launchStatus && (
          <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
            <LineLoader context="test" variant="inline" message={launchStatus.slice(0, 30)} />
          </div>
        )}

        {/* ── Universities Load Error Banner ── */}
        {practiceMode !== 'drill' && universitiesError && (
          <div
            style={{
              backgroundColor: 'var(--accent-soft)',
              borderColor: 'var(--accent)',
              color: 'var(--text)',
            }}
            className="p-4 rounded-2xl border text-xs sm:text-sm flex items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle size={18} className="text-[var(--accent)] shrink-0 mt-0.5" />
              <p className="text-[var(--text)] leading-relaxed font-medium">{universitiesError}</p>
            </div>
            <button
              type="button"
              onClick={() => setUniversitiesRetryKey((k) => k + 1)}
              className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[var(--accent)] text-[var(--accent-contrast)] hover:opacity-90 shrink-0 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* ── Error Banner ── */}
        {launchError && (
          <div
            ref={errorBannerRef}
            style={{
              backgroundColor: 'var(--accent-soft)',
              borderColor: 'var(--accent)',
              color: 'var(--text)',
            }}
            className="p-4 rounded-2xl border text-xs sm:text-sm flex flex-col gap-3"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle size={18} className="text-[var(--accent)] shrink-0 mt-0.5" />
                <p className="text-[var(--text)] leading-relaxed font-medium">{launchError}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setLaunchError(null);
                    setUniversitiesRetryKey((k) => k + 1);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold bg-[var(--accent)] text-[var(--accent-contrast)] hover:opacity-90 cursor-pointer"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => setLaunchError(null)}
                  className="text-xs font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                >
                  {t('common.close')}
                </button>
              </div>
            </div>
          </div>
        )}

        <div id="practice-mode-content" className="practice-mode-content">
        {practiceMode === 'quick' && (
          <>
        <Card id="practice-sprint" className="practice-panel practice-sprint practice-section">
          <div>
            <span className="practice-eyebrow practice-sprint-eyebrow">{t('dashboard.quickPractice')}</span>
            <h2 className="practice-card-title">{t('dashboard.tenMinSprint')}</h2>
            <p className="practice-muted">{t('dashboard.mcqsCount', { count: formatNumber(10) })} · Mathematics · 10 min</p>
            <p className="practice-muted">{t('test.sprintMarking')}</p>
          </div>
          <button
            type="button"
            onClick={() => launchTest('sprint')}
            disabled={launching}
            aria-busy={launchingType === 'sprint'}
            className="practice-bank-action practice-sprint-action"
          >
            <span>{launchingType === 'sprint' ? t('dashboard.preparingTest') : 'Start sprint'}</span>
            {launchingType === 'sprint' ? <ButtonLineLoader /> : <ArrowRight size={16} className="rtl-mirror" aria-hidden="true" />}
          </button>
        </Card>

        <section id="practice-universities" className="practice-section min-w-0">
          <div className="practice-section-heading">
            <div className="min-w-0">
              <h2 className="practice-section-title">{t('dashboard.universitiesTitle')}</h2>
              <p className="practice-muted">{t('dashboard.universitiesSubtitle')}</p>
            </div>
            {otherD1Universities.length > 1 && (
              <button
                type="button"
                className="practice-outline practice-all-banks"
                aria-expanded={allBanksOpen}
                aria-controls="practice-all-bank-picker practice-bank-cards"
                onClick={() => setAllBanksOpen((open) => !open)}
              >
                {allBanksOpen ? t('common.showLess') : 'All banks'}
              </button>
            )}
          </div>
          <div className="practice-all-bank-picker" id="practice-all-bank-picker" hidden={!allBanksOpen}>
            <label htmlFor="practice-bank-select" className="sr-only">{t('settings.targetUniversity')}</label>
              <select
                id="practice-bank-select"
                value={activeD1Uni?.slug || ''}
                onChange={(e) => openBank(e.target.value)}
                className="practice-bank-select"
              >
                {!activeD1Uni && <option value="" disabled>{t('settings.targetUniversity')}</option>}
                {(d1Universities || []).map((u) => (
                  <option key={u.id} value={u.slug}>
                    {u.name} ({u.mcq_count > 0 ? `${t('dashboard.mcqsCount', { count: formatNumber(accessiblePracticeCount(u)) })} · ${t('common.live')}` : t('common.comingSoon')})
                  </option>
                ))}
              </select>
          </div>
          {!activeD1Uni && urlUniversity && (
            <p className="practice-muted" role="status">This question bank isn’t available. Choose another university to practice.</p>
          )}
          <div className="practice-bank-grid" id="practice-bank-cards">
            {activeD1Uni && (
              <Card className="practice-panel practice-bank-card" data-practice-selected-bank>
                <div className="practice-bank-top">
                  <UniversityLogoBox name={activeD1Uni.name} logoUrl={activeD1Uni.logo_url} size="md" eager />
                  <div className="min-w-0 flex-1">
                    <h3 className="practice-card-title">{activeD1Uni.name}</h3>
                    <p className="practice-muted">{t('settings.targetUniversity')}</p>
                  </div>
                  <span className={activeD1Uni.mcq_count > 0 ? 'practice-status-live' : 'practice-status-soon'}>
                    {activeD1Uni.mcq_count > 0 ? t('common.live') : t('common.comingSoon')}
                  </span>
                </div>
                {activeD1Uni.mcq_count > 0 ? (
                  <>
                    <div className="practice-bank-meta">
                      <strong className="ltr-nums">{t('dashboard.mcqsCount', { count: formatNumber(accessiblePracticeCount(activeD1Uni)) })}</strong>
                      <span>{t('dashboard.browseBySubject')}</span>
                    </div>
                    {bankPapers.length > 0 && <UniversityPaperPicker bank={activeD1Uni} value={selectedPaperId} onChange={selectPaper}
                      inventory={d1SubjectsTree} checking={d1LoadingTopics} />}
                    {selectedPaper && (
                      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Topic scope">
                        <button type="button" className="practice-outline" aria-pressed={!paperTopics}
                          onClick={() => changeTopicScope('bank')}>Full bank</button>
                        <button type="button" className="practice-outline" aria-pressed={paperTopics}
                          onClick={() => changeTopicScope('paper')}>Selected stream / paper</button>
                      </div>
                    )}
                    {fullPractice && accessiblePracticeCount(activeD1Uni) > activeD1Uni.mcq_count &&
                      <p className="practice-muted">Full bank practice includes matching questions from linked banks.</p>}
                    {bankTopicError && <p role="alert" className="text-sm">Question inventory unavailable. <button type="button" className="underline" onClick={() => setBankTopicRetry(v => v + 1)}>Retry</button></p>}
                    <div className="practice-bank-controls" data-practice-bank-actions>
                      <button
                        type="button"
                        disabled={d1LoadingPractice || d1LoadingTopics || bankTopicError || !inventoryReady || !scopedBankSubjects.length}
                        aria-busy={d1LoadingPractice}
                        onClick={() => startD1UniversityPractice(topicsOpen && d1SelectedSubject !== 'all'
                          ? { subject: d1SelectedSubject, label: d1SelectedSubject }
                          : { label: t('dashboard.diffMixed') })}
                        className="practice-bank-action"
                      >
                        <span>{d1LoadingPractice ? t('dashboard.preparingTest') : t('dashboard.practiceNow')}</span>
                        {d1LoadingPractice ? <ButtonLineLoader /> : <ArrowRight size={16} className="rtl-mirror" aria-hidden="true" />}
                      </button>
                      <button
                        type="button"
                        className="practice-outline"
                        aria-expanded={topicsOpen}
                        aria-controls="practice-bank-topics"
                        onClick={() => setTopicsOpen((open) => !open)}
                      >
                        {topicsOpen ? 'Hide topics' : 'Browse topics & Study Mode'}
                        <ChevronDown size={15} aria-hidden="true" />
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="practice-muted">{t('dashboard.noMcqsForFilter')}</p>
                )}
                {accessiblePracticeCount(activeD1Uni) > activeD1Uni.mcq_count && (
                <details key={activeD1Uni.id} onToggle={event => setSeparateBankId(event.currentTarget.open ? activeD1Uni.id : undefined)}>
                  <summary className="practice-outline">Practice a linked bank separately</summary>
                  {separateBankId === activeD1Uni.id && <LinkedPracticePanel key={activeD1Uni.id} target={activeD1Uni} banks={d1Universities}
                  inventory={d1SubjectsTree} inventoryReady={!d1LoadingTopics && topicsSnapshot?.bankId === activeD1Uni.id}
                  disabled={d1LoadingPractice || launching}
                  onPractice={(rows,title)=>{setD1PracticeTitle(title);setD1PracticeMcqs(rows);setD1PracticeIndex(0);setD1SelectedAnswers({});setD1PracticeOpen(true);}}
                  />}
                </details>)}
                <div id="practice-bank-topics" className="practice-bank-topics" hidden={!topicsOpen || activeD1Uni.mcq_count <= 0}>
          {topicsOpen && !bankTopicError && (d1LoadingTopics || !inventoryReady ? (
            <LineLoader context="universities" variant="section" />
          ) : !activeD1Uni || activeD1Uni.mcq_count === 0 || scopedBankSubjects.length === 0 ? (
            <div className="p-4 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="min-w-0 flex-1 text-start">
                <span className="font-bold text-[var(--text)]">
                  {activeD1Uni?.name || ''} — {t('common.comingSoon')}
                </span>
                <p className="text-[var(--muted)] mt-0.5">
                  {t('dashboard.noMcqsForFilter')}
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full text-[10px] tabular-nums font-bold uppercase bg-[var(--surface)] border border-[var(--border)] text-[var(--muted)] shrink-0">
                {t('common.comingSoon')}
              </span>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Subject Pills */}
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setD1SelectedSubject('all')}
                  data-boardly-motion-choice aria-pressed={d1SelectedSubject === 'all'}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    d1SelectedSubject === 'all'
                      ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                      : 'bg-[var(--surface-2)] text-[var(--text)] border-[var(--border)]'
                  }`}
                >
                  {paperTopics ? 'All in this paper' : t('dashboard.allSubjects')} (<span className="ltr-nums">{formatNumber(visibleTopicTotal)}</span>)
                </button>
                {scopedBankSubjects.map((s) => (
                  <button
                    key={s.subject}
                    type="button"
                    onClick={() => setD1SelectedSubject(s.subject)}
                    data-boardly-motion-choice aria-pressed={d1SelectedSubject === s.subject}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                      d1SelectedSubject === s.subject
                        ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                        : 'bg-[var(--surface-2)] text-[var(--text)] border-[var(--border)]'
                    }`}
                  >
                    {s.subject} ({s.total})
                  </button>
                ))}
              </div>

              {/* Compact subject cards. Choosing a subject reveals its topics without launching a test. */}
              <div className="practice-subject-grid">
                {scopedBankSubjects
                  .filter((s) => d1SelectedSubject === 'all' || s.subject === d1SelectedSubject)
                  .map((s) => (
                    <div key={s.subject} className="practice-subject-card">
                      <details key={d1SelectedSubject} open={d1SelectedSubject === s.subject}>
                        <summary className="practice-subject-summary">
                          <span className="min-w-0 break-words">
                            <strong className="block text-[var(--text)]">{s.subject}</strong>
                            <span className="text-[var(--muted)] text-xs">
                              {t('dashboard.mcqsCount', { count: formatNumber(s.total) })}
                            </span>
                          </span>
                          <ChevronDown size={16} aria-hidden="true" />
                        </summary>
                        <div className="practice-topic-list">
                          {(s.topics || []).map((topicItem) => (
                            <div className="practice-topic-row" key={topicItem.topic}>
                              <div className="practice-topic-info">
                                <strong className="min-w-0 break-words">{topicItem.topic}</strong>
                                <span className="tabular-nums text-xs text-[var(--muted)]">{formatNumber(topicItem.count)} MCQs</span>
                              </div>
                              <div className="practice-topic-actions">
                                <button type="button" disabled={d1LoadingPractice}
                                  onClick={() => startD1UniversityPractice({ subject: s.subject, topic: topicItem.topic, label: `${s.subject} · ${topicItem.topic}` })}
                                  className="practice-topic" aria-label={`Practice ${topicItem.topic}`}>
                                  <Layers size={14} aria-hidden="true" /> Practice
                                </button>
                                <Link className="practice-topic practice-topic-study"
                                  to={chapterStudyHref({ universityId: activeD1Uni.id, subject: s.subject, topic: topicItem.topic, linkedMastery: fullPractice }, activeD1Uni.name, requestedPaper, paperTopics ? 'paper' : 'bank')}
                                  aria-label={`Study ${topicItem.topic}`}>
                                  <BookOpen size={14} aria-hidden="true" /> Study
                                </Link>
                              </div>
                            </div>
                          ))}
                        </div>
                      </details>
                      <button
                        type="button"
                        disabled={d1LoadingPractice}
                        onClick={() =>
                          startD1UniversityPractice({
                            subject: s.subject,
                            label: `${s.subject} (${t('dashboard.allTopics')})`,
                          })
                        }
                        className="practice-subject-action"
                      >
                        <span className="min-w-0 break-words">{t('dashboard.practiceNow')}: {s.subject}</span>
                        <ArrowRight size={14} className="text-[var(--accent)] rtl-mirror shrink-0" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          ))}
                </div>
              </Card>
            )}
            {visibleOtherBanks.map((bank) => (
              <Card key={bank.id} className="practice-panel practice-bank-card">
                <div className="practice-bank-top">
                  <UniversityLogoBox name={bank.name} logoUrl={bank.logo_url} size="md" />
                  <div className="min-w-0 flex-1">
                    <h3 className="practice-card-title">{bank.name}</h3>
                    {bank.mcq_count > 0 && <p className="practice-muted ltr-nums">{t('dashboard.mcqsCount', { count: formatNumber(accessiblePracticeCount(bank)) })}</p>}
                  </div>
                  <span className={bank.mcq_count > 0 ? 'practice-status-live' : 'practice-status-soon'}>
                    {bank.mcq_count > 0 ? t('common.live') : t('common.comingSoon')}
                  </span>
                </div>
                <button
                  type="button"
                  className="practice-outline w-full"
                  aria-label={`Open test bank: ${bank.name}`}
                  onClick={() => openBank(bank.slug)}
                >
                  Open test bank
                </button>
              </Card>
            ))}
          </div>
        </section>

          </>
        )}

        {practiceMode === 'mock' && (
          <Card id="practice-full" className="practice-panel practice-section min-w-0 justify-between flex flex-col">
            <div className="space-y-3.5 text-start">
              <div className="w-12 h-12 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] flex items-center justify-center shrink-0">
                <BookOpen size={22} className="text-[var(--text)]" />
              </div>
              <div>
                <h2
                  className="text-lg font-bold text-[var(--text)]"
                  style={{ fontFamily: 'var(--font-heading)', letterSpacing: '-0.02em' }}
                >
                  {t('dashboard.fullMock')}
                </h2>
                <p className="text-xs text-[var(--muted)] leading-relaxed mt-1">
                  {t('dashboard.universitiesSubtitle')}
                </p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="practice-mock-bank" className="text-xs font-semibold text-[var(--text)]">
                  {t('settings.targetUniversity')}
                </label>
                <select
                  id="practice-mock-bank"
                  className="practice-bank-select"
                  value={activeD1Uni?.slug || ''}
                  onChange={(event) => openBank(event.target.value)}
                >
                  <option value="" disabled>{t('settings.targetUniversity')}</option>
                  {d1Universities.map((bank) => (
                    <option key={bank.id} value={bank.slug} disabled={bank.mcq_count <= 0}>
                      {bank.name}{bank.mcq_count <= 0 ? ` · ${t('common.comingSoon')}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {activeD1Uni && <UniversityPaperPicker bank={activeD1Uni} value={selectedPaperId} onChange={selectPaper}
                inventory={d1SubjectsTree} checking={d1LoadingTopics} />}
            </div>

            {bankTopicError && <p role="alert" className="text-sm">Question inventory unavailable. <button type="button" className="underline" onClick={() => setBankTopicRetry(v => v + 1)}>Retry</button></p>}
            <button
              type="button"
              onClick={() => {
                if (!activeD1Uni || (bankPapers.length && !selectedPaper)) return;
                navigate(`/dashboard?${new URLSearchParams({ mockBank: activeD1Uni.id, paper: selectedPaper?.id ?? "" })}`);
              }}
              disabled={launching || (bankPapers.length > 0 && !selectedPaper) || d1LoadingTopics || bankTopicError || !d1SubjectsTree.length}
              className="relative overflow-hidden btn-outline w-full mt-4 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2 motion-safe:transition-transform motion-safe:active:scale-95"
              style={{ height: '48px' }}
            >
              <span>{t('dashboard.setupTest')}</span>
              <ArrowRight size={16} className="rtl-mirror" />
            </button>
          </Card>

        )}

        {practiceMode === 'drill' && (
          <Card id="practice-drill" className="practice-panel practice-section min-w-0 justify-between flex flex-col">
            <div className="space-y-3.5 text-start">
              <div className="w-12 h-12 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] flex items-center justify-center shrink-0">
                <Target size={22} className="text-[var(--text)]" />
              </div>
              <div>
                <h2
                  className="text-lg font-bold text-[var(--text)]"
                  style={{ fontFamily: 'var(--font-heading)', letterSpacing: '-0.02em' }}
                >
                  {t('dashboard.chapterDrill')}
                </h2>
                <p className="text-xs text-[var(--muted)] leading-relaxed mt-1">
                  Choose a subject, chapters, question count, and difficulty.
                </p>
              </div>

              {/* Current Configuration Summary */}
              <div className="p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] space-y-1.5 text-xs">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[var(--muted)]">{t('dashboard.subjects')}:</span>
                  <strong className="text-[var(--text)] font-semibold capitalize">{drillSubject}</strong>
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[var(--muted)]">{t('dashboard.questionCount')}:</span>
                  <strong className="text-[var(--text)] font-semibold ltr-nums">
                    {formatNumber(drillCount)}
                  </strong>
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[var(--muted)]">{t('dashboard.difficulty')}:</span>
                  <strong className="text-[var(--text)] font-semibold">
                    {t(`dashboard.diff${drillDifficulty.charAt(0).toUpperCase()}${drillDifficulty.slice(1)}` as const)}
                  </strong>
                </div>
              </div>
            </div>

            <button
              onClick={() => {
                setDrillStep(1);
                setDrillModalOpen(true);
              }}
              disabled={launching}
              className="relative overflow-hidden btn-outline w-full mt-4 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2 motion-safe:transition-transform motion-safe:active:scale-95"
              style={{ height: '48px' }}
            >
              {launchingType === 'drill' ? (
                <>
                  <span>{t('dashboard.preparingTest')}</span>
                  <ButtonLineLoader />
                </>
              ) : (
                <>
                  <Sliders size={16} />
                  <span>{t('dashboard.setupTest')}</span>
                </>
              )}
            </button>
          </Card>
        )}
        </div>

        {/* Admin-configured MCQ Hub ad slot below Practice options (hidden for Pro/Plus with ad-free ON) */}
        <AdSlot slotId="mcq_hub" instanceKey="practice-hub" wrapperClassName="pt-1" />

        {drillModalOpen && (
          <PracticePickerLayer
            labelId="practice-drill-picker-title"
            close={() => setDrillModalOpen(false)}
            panelClass="relative w-full max-w-xl max-h-[90dvh] glass-panel rounded-t-[28px] sm:rounded-[28px] p-5 sm:p-6 flex flex-col gap-4 overflow-y-auto animate-in slide-in-from-bottom-6 sm:zoom-in-95 duration-200 text-[var(--text)] overscroll-contain"
          >
              {/* Modal Top Header with Steps Indicator */}
              <div className="flex items-center justify-between pb-3 border-b border-[var(--glass-border)]">
                <div className="text-start">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-[10px] font-heading font-bold uppercase tracking-wider text-[var(--accent)] ltr-nums">
                      {formatNumber(drillStep)} / 2
                    </span>
                    <span className="text-[10px] text-[var(--muted)]">·</span>
                    <span className="text-[10px] text-[var(--muted)]">{t('dashboard.chapterDrill')}</span>
                  </div>
                  <h3 id="practice-drill-picker-title" className="text-lg font-bold text-[var(--text)] font-heading">
                    {drillStep === 1 ? t('dashboard.subjects') : `${formatSubjectName(drillSubject)} · ${t('dashboard.setupTest')}`}
                  </h3>
                </div>

                <button
                  type="button"
                  onClick={() => setDrillModalOpen(false)}
                  aria-label={t('common.close')}
                  className="w-8 h-8 rounded-full glass-pill flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                >
                  <span className="boardly-close-word" aria-hidden="true">{t('common.close')}</span>
                </button>
              </div>

              {/* ── STEP 1: SELECT SUBJECT ── */}
              {drillStep === 1 && (
                <div className="space-y-4">
                  <p className="text-xs text-[var(--muted)] text-start">
                    {t('dashboard.browseBySubject')}
                  </p>

                  <div className="grid grid-cols-2 gap-2.5">
                    {allTaxonomySubjects.map((sub) => {
                      const isSelected = drillSubject === sub.slug;
                      return (
                        <button
                          key={sub.slug}
                          type="button"
                          onClick={() => {
                            setDrillSubject(sub.slug);
                            if (drillSubject !== sub.slug) setDrillChapters([]);
                            setDrillStep(2);
                          }}
                          className={`p-4 rounded-2xl border text-start flex flex-col justify-between gap-3 transition-all cursor-pointer ${
                            isSelected
                              ? 'border-[var(--accent)] bg-[var(--surface-2)] shadow-xs'
                              : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-2)]'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-bold text-[var(--text)]">{sub.name}</span>
                            <ChevronRight size={14} className="text-[var(--muted)] rtl-mirror" />
                          </div>
                          <span className="text-[11px] text-[var(--muted)]">
                            {isSubjectPoolSupported(sub.slug) ? t('nav.mcqs') : t('dashboard.subjects')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ── STEP 2: NUMBER OF MCQS + DIFFICULTY + START ── */}
              {drillStep === 2 && (
                <div className="space-y-5 text-start">
                  <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[var(--muted)]">{t('dashboard.subjects')}:</span>
                      <strong className="text-[var(--text)] font-semibold capitalize tabular-nums text-sm">
                        {formatSubjectName(drillSubject)}
                      </strong>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDrillStep(1)}
                      className="text-[11px] text-[var(--accent)] hover:underline font-semibold cursor-pointer"
                    >
                      {t('common.edit')}
                    </button>
                  </div>

                  {drillTopics.length > 0 && (
                    <div>
                      <div id="boardly-drill-chapters-label" className="block text-xs font-bold text-[var(--text)] uppercase tracking-wider mb-2">Chapters</div>
                      <div role="group" aria-labelledby="boardly-drill-chapters-label" className="flex flex-wrap gap-2">
                        <button type="button" aria-pressed={drillChapters.length === 0} onClick={() => setDrillChapters([])} className={`rounded-xl border px-3 py-2 text-xs ${drillChapters.length === 0 ? 'border-[var(--accent)] font-bold' : 'border-[var(--border)]'}`}>All chapters</button>
                        {drillTopics.map(({topic}) => <button type="button" key={topic} aria-pressed={drillChapters.includes(topic)} onClick={() => setDrillChapters(previous => previous.includes(topic) ? previous.filter(x => x !== topic) : [...previous, topic])} className={`rounded-xl border px-3 py-2 text-xs ${drillChapters.includes(topic) ? 'border-[var(--accent)] font-bold' : 'border-[var(--border)]'}`}>{topic}</button>)}
                      </div>
                    </div>
                  )}

                  <div>
                    <div id="boardly-drill-count-label" className="block text-xs font-bold text-[var(--text)] uppercase tracking-wider mb-2">
                      {t('dashboard.questionCount')}:
                    </div>
                    <div role="group" aria-labelledby="boardly-drill-count-label" className="grid grid-cols-4 gap-2">
                      {[10, 20, 30, 40].map((num) => (
                        <button
                          key={num}
                          type="button"
                          data-boardly-motion-choice aria-pressed={drillCount === num}
                          onClick={() => setDrillCount(num)}
                          className={`py-3 rounded-xl border text-center transition-all cursor-pointer ltr-nums ${
                            drillCount === num
                              ? 'border-[var(--accent)] bg-[var(--surface-2)] text-[var(--text)] font-bold ring-1 ring-[var(--accent)]'
                              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          <span className="block text-sm">{formatNumber(num)}</span>
                          <span className="block text-[10px] text-[var(--muted)]">{num}m</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div id="boardly-drill-difficulty-label" className="block text-xs font-bold text-[var(--text)] uppercase tracking-wider mb-2">
                      {t('dashboard.difficulty')}:
                    </div>
                    <div role="group" aria-labelledby="boardly-drill-difficulty-label" className="grid grid-cols-4 gap-2">
                      {(['easy', 'medium', 'hard', 'mixed'] as const).map((diff) => (
                        <button
                          key={diff}
                          type="button"
                          data-boardly-motion-choice aria-pressed={drillDifficulty === diff}
                          onClick={() => setDrillDifficulty(diff)}
                          className={`py-3 rounded-xl border text-center text-xs transition-all cursor-pointer ${
                            drillDifficulty === diff
                              ? 'border-[var(--accent)] bg-[var(--surface-2)] text-[var(--text)] font-bold ring-1 ring-[var(--accent)]'
                              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          {t(`dashboard.diff${diff.charAt(0).toUpperCase()}${diff.slice(1)}` as const)}
                        </button>
                      ))}
                    </div>
                  </div>

                  <dl className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-xs">
                    <div><dt className="text-[var(--text-muted)]">{t('dashboard.timeLimit')}</dt><dd className="mt-0.5 font-semibold tabular-nums">{formatNumber(drillCount)} min</dd></div>
                    <div><dt className="text-[var(--text-muted)]">{t('test.correctWrongMarking')}</dt><dd className="mt-0.5 font-semibold tabular-nums">+{formatNumber(drillMarking.correctMarks)} / {formatNumber(drillMarking.negativePenalty)}</dd></div>
                    </dl>
                  <p className="text-xs text-[var(--text-muted)]">{t('test.oneSubjectBlank')}</p>
                  <div className="flex items-center justify-between pt-3 border-t border-[var(--border)]">
                    <button
                      type="button"
                      onClick={() => setDrillStep(1)}
                      className="btn-outline px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <ChevronLeft size={14} className="rtl-mirror" />
                      <span>{t('common.back')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setDrillModalOpen(false);
                        launchTest('drill', {
                          subject: drillSubject,
                          chapters: drillChapters,
                          count: drillCount,
                          difficulty: drillDifficulty,
                        });
                      }}
                      className="btn-red px-6 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer shadow-md"
                    >
                      <Sparkles size={14} />
                      <span>{t('dashboard.startNow')}</span>
                      <ArrowRight size={14} className="rtl-mirror" />
                    </button>
                  </div>
                </div>
              )}
          </PracticePickerLayer>
        )}

        {/* ── FULL-SCREEN UNIVERSITY PRACTICE RUNNER (100dvh, solid surface, no blur) ── */}
        {d1PracticeOpen && d1PracticeMcqs.length > 0 && (
          <div className="fixed inset-0 z-[100] w-screen h-[100dvh] flex flex-col bg-[var(--bg)] text-[var(--text)] overflow-y-auto p-4 sm:p-6">
            <div className="w-full max-w-[760px] mx-auto rounded-3xl bg-[var(--surface)] border border-[var(--border)] p-5 sm:p-6 space-y-5 text-[var(--text)]">
              {(() => {
                const currentQ = d1PracticeMcqs[d1PracticeIndex] || d1PracticeMcqs[0];
                const chosen = d1SelectedAnswers[currentQ.id];
                const isAnswered = Boolean(chosen);
                const correctCount = d1PracticeMcqs.filter(
                  (m) => d1SelectedAnswers[m.id] && d1SelectedAnswers[m.id] === m.correct_answer
                ).length;
                const answeredCount = Object.keys(d1SelectedAnswers).length;

                return (
                  <>
                    <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--border)]">
                      <div className="flex items-center gap-3 min-w-0">
                        {activeD1Uni && (
                          <UniversityLogoBox
                            name={activeD1Uni.name}
                            logoUrl={activeD1Uni.logo_url}
                            size="sm"
                            eager
                          />
                        )}
                        <div className="min-w-0 text-start">
                          <span className="text-[10px] tabular-nums uppercase font-bold text-[var(--accent)]">
                            {t('nav.practice')}
                          </span>
                          <h3 className="text-base sm:text-lg font-bold text-[var(--text)] truncate">
                            {d1PracticeTitle}
                          </h3>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-xs tabular-nums font-bold px-2.5 py-1 rounded-full bg-[var(--surface-2)] border border-[var(--border)] ltr-nums">
                          {t('test.score')}: {formatNumber(correctCount)}/{formatNumber(answeredCount)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setD1PracticeOpen(false)}
                          aria-label={t('common.close')}
                          className="p-1.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                        >
                          <span className="boardly-close-word" aria-hidden="true">{t('common.close')}</span>
                        </button>
                      </div>
                    </div>

                    {d1ReportToast && (
                      <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 text-xs font-semibold">
                        {d1ReportToast}
                      </div>
                    )}

                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2.5 py-0.5 rounded-full tabular-nums text-[10px] font-bold bg-[var(--surface-2)] border border-[var(--border)] ltr-nums">
                          {formatNumber(d1PracticeIndex + 1)} / {formatNumber(d1PracticeMcqs.length)}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full tabular-nums text-[10px] bg-[var(--surface-2)] border border-[var(--border)]">
                          {currentQ.subject} · {currentQ.topic}
                        </span>
                        <span className="px-2 py-0.5 rounded-full tabular-nums text-[10px] uppercase bg-[var(--surface-2)] border border-[var(--border)]">
                          {currentQ.difficulty}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={async () => {
                          await submitMcqReport({
                            mcq_id: currentQ.id,
                            university_id: currentQ.university_id,
                            reason: 'student_flag',
                            details: `Flagged from ${d1PracticeTitle}`,
                            reported_by: user?.uid || 'student',
                          });
                          setD1ReportToast(t('test.reportSubmitted'));
                          setTimeout(() => setD1ReportToast(null), 3000);
                        }}
                        className="text-[11px] text-[var(--muted)] hover:text-[var(--accent)] flex items-center gap-1 cursor-pointer"
                      >
                        <Flag size={12} />
                        <span>{t('common.report')}</span>
                      </button>
                    </div>

                    <div className="p-4 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] text-sm sm:text-base leading-relaxed" dir="ltr">
                      <MathText text={currentQ.question} block />
                    </div>

                    <div className="grid grid-cols-1 gap-2.5" dir="ltr">
                      {(() => {
                        const cleanOpts = repairSplitOrGarbledMcqOptions([
                          currentQ.option_a,
                          currentQ.option_b,
                          currentQ.option_c,
                          currentQ.option_d,
                        ]);
                        return (
                          [
                            ['A', cleanOpts[0]],
                            ['B', cleanOpts[1]],
                            ['C', cleanOpts[2]],
                            ['D', cleanOpts[3]],
                          ] as const
                        );
                      })().map(([letter, text]) => {
                        const isSelected = chosen === letter;
                        const isCorrect = currentQ.correct_answer === letter;
                        let styleClass =
                          'border-[var(--border)] bg-[var(--surface-2)] hover:border-[var(--text-muted)]';
                        if (isAnswered) {
                          if (isCorrect) {
                            styleClass = 'border-emerald-500 bg-emerald-500/15 text-[var(--text)]';
                          } else if (isSelected) {
                            styleClass = 'border-red-500 bg-red-500/15 text-[var(--text)]';
                          }
                        }

                        return (
                          <button
                            key={letter}
                            type="button"
                            onClick={() => {
                              if (isAnswered) return;
                              if (currentQ.id && /^[ABCD]$/.test(currentQ.correct_answer || '')) void trackStreakBatch('mcq', [currentQ.id]).catch(() => {});
                              setD1SelectedAnswers((prev) => ({
                                ...prev,
                                [currentQ.id]: letter,
                              }));
                            }}
                            className={`p-3.5 rounded-2xl border text-left flex items-start gap-3 transition-all cursor-pointer ${styleClass}`}
                          >
                            <span
                              className={`w-6 h-6 rounded-full text-xs tabular-nums font-bold flex items-center justify-center shrink-0 ${
                                isAnswered && isCorrect
                                  ? 'bg-emerald-500 text-white'
                                  : isAnswered && isSelected
                                  ? 'bg-red-500 text-white'
                                  : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text)]'
                              }`}
                            >
                              {letter}
                            </span>
                            <div className="text-xs sm:text-sm flex-1 pt-0.5">
                              <MathText text={text} />
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {isAnswered && (
                      <div className="p-4 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] text-xs space-y-1.5">
                        <div className="font-bold tabular-nums uppercase text-[11px] flex items-center gap-2">
                          <span
                            className={
                              chosen === currentQ.correct_answer
                                ? 'text-emerald-500'
                                : 'text-red-500'
                            }
                          >
                            {chosen === currentQ.correct_answer
                              ? t('test.correct')
                              : `${t('test.incorrect')} — ${t('test.correctAnswer')}: ${currentQ.correct_answer}`}
                          </span>
                        </div>
                        {currentQ.explanation && (
                          <div className="text-[var(--text)] pt-1" dir="ltr">
                            <MathText text={currentQ.explanation} block />
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-3 border-t border-[var(--border)]">
                      <button
                        type="button"
                        disabled={d1PracticeIndex === 0}
                        onClick={() => setD1PracticeIndex((i) => Math.max(0, i - 1))}
                        className="px-4 py-2 rounded-xl border border-[var(--border)] text-xs font-bold disabled:opacity-40 flex items-center gap-1 cursor-pointer"
                      >
                        <ChevronLeft size={14} className="rtl-mirror" />
                        <span>{t('test.previous')}</span>
                      </button>

                      <button
                        type="button"
                        disabled={d1PracticeIndex + 1 >= d1PracticeMcqs.length}
                        onClick={() =>
                          setD1PracticeIndex((i) => Math.min(d1PracticeMcqs.length - 1, i + 1))
                        }
                        className="btn-red px-5 py-2 rounded-xl text-xs font-bold disabled:opacity-40 flex items-center gap-1 cursor-pointer"
                      >
                        <span>{t('test.next')}</span>
                        <ChevronRight size={14} className="rtl-mirror" />
                      </button>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        )}

        {/* ── Daily Limit Blocked Sheet ── */}
        <DailyLimitBlockedSheet
          isOpen={blockedSheetOpen && !effectivePlan.isSuperAdmin}
          onClose={() => setBlockedSheetOpen(false)}
          testsUsed={Math.max(todayAttempts, dailyTestLimit)}
          dailyLimit={dailyTestLimit}
          planTier={effectivePlan.plan}
        />
      </div>
    </DashboardErrorBoundary>
  );
}

export default PracticePage;

