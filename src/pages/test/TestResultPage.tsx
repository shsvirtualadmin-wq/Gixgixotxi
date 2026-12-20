import { AnswerSplit } from '@/components/test/AnswerSplit';
import '@/styles/testWorkspace.css';
import { RetryMissedPractice } from '@/components/dashboard/RetryMissedPractice';
import { missedPracticeItems } from '@/utils/resultsStudyFocus';
import { QuickReview } from '@/components/dashboard/StudyReview';
import { practiceRun, remember, type Run } from '@/utils/studyReview';
import { useEffect, useState } from 'react';
import { Link, useLocation, useParams, useNavigate } from 'react-router-dom';
import { getAttempt, reportQuestion } from '@/services/testEngine';
import { useAuth } from '@/contexts/AuthContext';
import { MathText } from '@/components/ui/MathText';
import { Button } from '@/components/ui/Button';
import { LineLoader, ButtonLineLoader } from '@/components/ui/LineLoader';
import { ErrorState } from '@/components/ui/ErrorState';
import { PdfDownloadButton } from '@/components/drill/PdfDownloadButton';
import {
  CheckCircle,
  XCircle,
  Clock,
  ArrowRight,
  BookOpen,
  Check,
  X,
  Bookmark,
  Bot,
  RotateCcw,
  Flag,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { getUniversityCriteria, getSectionCriteria } from '@/constants/universityCriteria';
import { createPracticeMentorHandoff } from '@/components/ai/practiceMentorHandoff';
import { attemptedAccuracy, missedTopicPracticeLink } from '@/utils/examStudyFlow';
import { routes } from '@/utils/routes';
import type { AttemptDoc } from '@/types/index';
import { AdSlot } from '@/components/AdSlot';
import { AD_SLOTS } from '@/config/ads';
import { useLanguage } from '@/contexts/LanguageContext';

type ReviewFilter = 'all' | 'mistakes' | 'flagged';

export function TestResultPage() {
  const { attemptId } = useParams<{ attemptId: string }>();
  const { user } = useAuth();
  const { t, formatNumber } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();

  const [review, setReview] = useState<{run:Run,saved:boolean} | null>(null);
  const [attempt, setAttempt] = useState<AttemptDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [retryCount, setRetryCount] = useState(0);
  const [error, setError] = useState<{ code?: string; message: string } | null>(null);
  const reviewMode = new URLSearchParams(location.search).get('review');
  const directReview = reviewMode === 'mistakes';
  const retryMissed = reviewMode === 'retry';
  const openReview = (view: 'retry' | 'mistakes') => {
    const next = new URLSearchParams(location.search);
    next.set('review', view);
    navigate({ pathname: location.pathname, search: next.toString() }, { preventScrollReset: true });
  };
  const [filter, setFilter] = useState<ReviewFilter>(directReview ? 'mistakes' : 'all');
  useEffect(() => {
    setFilter(directReview ? 'mistakes' : 'all');
    if ((directReview || retryMissed) && attempt?.id === attemptId && !loading) {
      const region = retryMissed ? 'retry-missed-practice' : 'answer-review';
      document.getElementById(region)?.scrollIntoView({ block: 'start' });
    }
  }, [directReview, retryMissed, attempt, attemptId, loading]);

  // Report modal state
  const [reportingQuestionId, setReportingQuestionId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState<string>('wrong_key');
  const [reportComment, setReportComment] = useState('');
  const [reporting, setReporting] = useState(false);
  const [reportSuccess, setReportSuccess] = useState(false);

  useEffect(() => {
    if (!attemptId || !user?.uid) return;
    let mounted = true;
    setLoading(true);
    setError(null);
    setAttempt(null);


    getAttempt(attemptId)
      .then((data) => {
        if (!mounted) return;
        if (data.uid !== user.uid && data.userId !== user.uid) throw new Error('Attempt not found');
        if (data.status === 'abandoned') {
          throw new Error('This attempt was left incomplete. No results were saved.');
        }
        if (data.status !== 'completed') {
          navigate(`/test/${attemptId}`, { replace: true });
          return;
        }
        const run = practiceRun(data);
        setReview({run,saved:remember(user.uid,run)});
        setAttempt(data);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!mounted) return;
        const e = err as { code?: string; message?: string };
        console.error('[TestResultPage] Error fetching attempt:', err);
        setError({
          code: e.code,
          message: e.message ?? 'Failed to load test results',
        });
        setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [attemptId, navigate, retryCount, user?.uid]);

  if (loading) {
    return (
      <div style={{ maxWidth: 860, margin: '2rem auto', padding: '1rem' }}>
        <LineLoader context="results" variant="section" />
      </div>
    );
  }

  if (error || !attempt) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2rem' }}>
        <ErrorState
          title={t('common.somethingWrong')}
          error={error}
          onRetry={() => setRetryCount((c) => c + 1)}
          onBack={() => navigate('/dashboard/practice', { replace: true })}
          backLabel={t('common.back')}
        />
      </div>
    );
  }

  const questions = attempt.questions ?? [];
  const total = attempt.totalQuestions || questions.length;
  const score = attempt.score ?? 0;
  const percentage = attempt.percentage ?? 0;
  const correctCount = attempt.correctAnswers ?? 0;
  const wrongCount = attempt.wrongAnswers ?? 0;
  const unansweredCount = attempt.unanswered ?? 0;
  const userAnswers = attempt.userAnswers ?? {};
  const flagged = attempt.flagged ?? [];
  const accuracy = attemptedAccuracy(correctCount, wrongCount);
  const missedItems = review?.run.id === `practice:${attempt.id}` ? missedPracticeItems(review.run.items) : [];

  const formatTime = (secs?: number) => {
    if (!secs) return '—';
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}m ${s}s`;
  };

  // Filtered Questions for Review
  const filteredQuestions = questions.map((q, idx) => ({ q, idx })).filter(({ q, idx }) => {
    if (filter === 'all') return true;
    if (filter === 'flagged') return flagged.includes(idx);
    if (filter === 'mistakes') {
      const ans = userAnswers[String(idx)];
      return !q.isUnavailable && typeof q.correct === 'number' && ans !== q.correct;
    }
    return true;
  });

  return (
    <div className="w-full max-w-4xl mx-auto px-3 sm:px-6 py-6 sm:py-10 pb-20 flex flex-col gap-6 min-w-0 max-w-full overflow-x-hidden">
      {/* Hero Scorecard */}
      <div className="exam-summary border border-[var(--border)] bg-[var(--surface)] rounded-3xl p-3.5 sm:p-8 flex flex-col items-center text-center gap-4 w-full max-w-full min-w-0">
        {percentage >= 75 && <img src="/bodi-proud.webp" alt="" width={64} height={64} className="inline-block shrink-0 align-middle" />}
        <span className="section-chip break-words max-w-full text-center">
          {t('test.resultsTitle')} · {attempt.subject ?? t('nav.practice')}
        </span>

        <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">{t('test.examScore')}</p>
        {/* Score includes the test marking scheme. Accuracy uses answered questions only. */}
        <div className="exam-score flex items-baseline justify-center gap-3 flex-wrap max-w-full ltr-nums">
          <span
            className="font-[family-name:var(--font-stats)] tabular-nums text-5xl sm:text-7xl font-extrabold leading-none"
            style={{
              color: percentage >= 70 ? 'var(--success)' : percentage >= 40 ? 'var(--warning)' : 'var(--danger)',
            }}
          >
            {formatNumber(percentage)}%
          </span>
          <span className="font-heading text-xl sm:text-2xl font-bold text-[var(--text-muted)]">
            ({formatNumber(score)} / {formatNumber(attempt.maxMarks || total)})
          </span>
        </div>

        <AnswerSplit
          correct={correctCount}
          wrong={wrongCount}
          correctLabel={t('test.correct')}
          wrongLabel={t('test.incorrect')}
          format={formatNumber}
        />
        <div className="glass-row rounded-2xl px-4 py-2.5 text-sm text-[var(--text)]">
          <strong>{accuracy === null ? '—' : `${formatNumber(accuracy)}%`}</strong>
          <span className="ms-2 text-[var(--text-muted)]">{t('test.attemptedAccuracy')}</span>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {accuracy === null ? t('test.noAttempts') : t('test.correctOfAnswered', { correct: formatNumber(correctCount), answered: formatNumber(correctCount + wrongCount) })}
          </p>
        </div>

        <p className="text-sm sm:text-base text-[var(--text-muted)] max-w-md break-words px-2 leading-relaxed">
          {percentage >= 75
            ? t('test.greatJob')
            : percentage >= 50
            ? t('test.keepPracticing')
            : t('test.needsWork')}
        </p>

        {(() => {
          const isSprint =
            attempt.mode === 'sprint' ||
            (attempt.title && attempt.title.toLowerCase().includes('sprint')) ||
            (attempt.university && attempt.university.toLowerCase().includes('sprint'));
          if (isSprint) {
            return (
              <p className="text-xs text-[var(--text-muted)] glass-pill px-3.5 py-1.5 rounded-2xl sm:rounded-full max-w-full break-words text-center leading-relaxed">
                ⚡ 10-Minute Sprint marking scheme: Standard (+1.0 / 0.0) · No negative marking
              </p>
            );
          }

          const uniCriteria = getUniversityCriteria(attempt.university);
          const sections = uniCriteria.sections || [];
          const penalizedSections = sections.filter((s) => s.negativePenalty && s.negativePenalty !== 0);
          const nonPenalizedSections = sections.filter((s) => !s.negativePenalty || s.negativePenalty === 0);

          let markingDetail = '';
          const defaultCorrect = sections[0]?.correctMarks ?? 1;
          const defaultPenalty = sections[0]?.negativePenalty ?? 0;
          if (uniCriteria.hasNegativeMarking) {
            if (penalizedSections.length > 0 && nonPenalizedSections.length > 0) {
              const penText = penalizedSections.map((s) => s.subject).join(' & ');
              const nonPenText = nonPenalizedSections.map((s) => s.subject).join(' & ');
              const pMark = penalizedSections[0].correctMarks;
              const pPen = penalizedSections[0].negativePenalty;
              const npMark = nonPenalizedSections[0].correctMarks;
              markingDetail = `${penText} (+${pMark} / ${pPen}), ${nonPenText} (+${npMark} / 0 NO PENALTY)`;
            } else {
              markingDetail = `+${defaultCorrect} correct / ${defaultPenalty} penalty per wrong answer (${uniCriteria.negativeMarking})`;
            }
          } else {
            markingDetail = `Standard marking: +${defaultCorrect} per correct answer (No negative marking)`;
          }

          return (
            <p
              className={`text-xs px-3.5 py-1.5 rounded-2xl sm:rounded-full border border-[var(--glass-border)] max-w-full break-words text-center leading-relaxed ${
                uniCriteria.hasNegativeMarking ? 'text-[var(--warning)] bg-amber-500/10' : 'text-[var(--text-muted)] glass-pill'
              }`}
            >
              ⚡ {uniCriteria.name} marking scheme: {markingDetail}
            </p>
          );
        })()}

        {/* Key Metrics Row: 2-column grid on mobile, 4-column on desktop */}
        <div className="exam-metrics grid grid-cols-2 sm:grid-cols-4 gap-3 w-full max-w-xl mt-2 min-w-0">
          <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-2xl px-1.5 py-3 sm:p-3.5 min-w-0 text-center tabular-nums">
            <p className="font-heading text-xl sm:text-2xl font-extrabold text-[var(--success)] ltr-nums">{formatNumber(correctCount)}</p>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">{t('test.correct')}</p>
          </div>

          <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-2xl px-1.5 py-3 sm:p-3.5 min-w-0 text-center tabular-nums">
            <p className="font-heading text-xl sm:text-2xl font-extrabold text-[var(--danger)] ltr-nums">{formatNumber(wrongCount)}</p>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">{t('test.incorrect')}</p>
          </div>

          <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-2xl px-1.5 py-3 sm:p-3.5 min-w-0 text-center tabular-nums">
            <p className="font-heading text-xl sm:text-2xl font-extrabold text-[var(--text-muted)] ltr-nums">{formatNumber(unansweredCount)}</p>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">{t('test.skipped')}</p>
          </div>

          <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-2xl px-1.5 py-3 sm:p-3.5 min-w-0 text-center tabular-nums">
            <p className="font-heading text-base sm:text-xl font-extrabold text-[var(--text)] ltr-nums">
              {formatTime(attempt.timeTakenSeconds)}
            </p>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">{t('test.timeTaken')}</p>
          </div>
        </div>

        {/* Action CTAs: stacked full-width on mobile */}
        <div className="flex flex-col sm:flex-row flex-wrap justify-center w-full sm:w-auto gap-3 mt-3">
          {missedItems.length > 0 && !retryMissed && (
            <Button variant="primary" size="md" onClick={() => openReview('retry')} className="w-full sm:w-auto justify-center">
              <RotateCcw size={16} aria-hidden="true" /> Retry missed questions
            </Button>
          )}
          <PdfDownloadButton
            label={`${t('test.resultsTitle')} (PDF)`}
            variant="primary"
            className="w-full sm:w-auto"
            onDownload={async (onProgress, signal) => {
              const { exportDrillResultToPdf } = await import('@/utils/testPdfExporter');
              const gradedQuestions = questions.map((q, idx) => {
                const chosenIdx = userAnswers[String(idx)];
                const optionCount = q.options.length;
                const validIndex = (index: number | undefined): index is number =>
                  typeof index === 'number' && Number.isInteger(index) && index >= 0 && index < optionCount;
                const correctIndex = validIndex(q.correct) ? q.correct : undefined;
                const selectedIndex = validIndex(chosenIdx) ? chosenIdx : null;
                return {
                  id: q.id || `q-${idx + 1}`,
                  question: q.q,
                  options: q.options,
                  correctIndex,
                  selectedIndex,
                  isCorrect: correctIndex !== undefined && selectedIndex === correctIndex,
                  explanation: q.explain || '',
                  position: idx + 1,
                  topic: q.chapter || q.subject || 'General',
                  difficulty: q.difficulty || 'medium',
                };
              });
              await exportDrillResultToPdf({
                testTitle: attempt.title || `${attempt.subject || 'Practice'} Test Result`,
                subject: attempt.subject || attempt.university || 'General',
                studentName: user?.displayName || 'Student',
                score,
                maxScore: attempt.maxMarks || total,
                totalQuestions: total,
                percentage,
                timeTakenSeconds: attempt.timeTakenSeconds || 0,
                gradedQuestions,
                signal,
                onProgress,
              });
            }}
          />

          <Button
            variant="primary"
            size="md"
            onClick={() =>
              navigate(
                routes.dashboardPractice({
                  subject: attempt.subject && attempt.subject !== 'Any' ? attempt.subject : undefined,
                  chapter: (attempt as any).chapter || undefined,
                  university:
                    attempt.university && attempt.university !== 'Any'
                      ? attempt.university
                      : undefined,
                })
              )
            }
            className="w-full sm:w-auto justify-center"
            style={{ gap: 8 }}
          >
            <RotateCcw size={16} />
            <span>{t('test.retakeTest')}</span>
          </Button>

          <Button
            variant="secondary"
            size="md"
            onClick={() => navigate('/dashboard/results')}
            className="w-full sm:w-auto justify-center"
            style={{ gap: 8 }}
          >
            <BookOpen size={16} />
            <span>{t('nav.results')}</span>
          </Button>

          <Button
            variant="secondary"
            size="md"
            onClick={() => navigate('/dashboard')}
            className="w-full sm:w-auto justify-center"
            style={{ gap: 8 }}
          >
            <span>{t('test.backToDashboard')}</span>
            <ArrowRight size={16} className="rtl-mirror" />
          </Button>
        </div>
      </div>

      {retryMissed && (
        <RetryMissedPractice key={attempt.id} items={missedItems} onReview={() => openReview('mistakes')} />
      )}

      {/* Ad Slot below score summary */}
      <AdSlot slotId={AD_SLOTS.result_below} wrapperClassName="my-6 sm:my-8" />

      {review && <QuickReview {...review} />}
      {/* Review Section */}
      <div id="answer-review" className="min-w-0 max-w-full scroll-mt-24">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 min-w-0 max-w-full">
          <div className="text-start">
            <h3 className="font-heading text-lg sm:text-xl font-bold text-[var(--text)]">
              {t('test.reviewAnswers')}
            </h3>
            <p className="text-xs sm:text-sm text-[var(--text-muted)]">
              {t('test.explanation')}
            </p>
          </div>

          {/* Filter Pills */}
          <div className="flex items-center gap-1.5 flex-wrap max-w-full">
            {(
              [
                { id: 'all', label: `${t('common.all')} (${formatNumber(questions.length)})` },
                { id: 'mistakes', label: `${t('test.incorrect')} (${formatNumber(wrongCount + unansweredCount)})` },
                { id: 'flagged', label: `${t('test.flagged')} (${formatNumber(flagged.length)})` },
              ] as const
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(tab.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--accent)] text-white font-semibold shadow-sm'
                      : 'glass-pill text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Question Cards List */}
        <div className="flex flex-col gap-4 min-w-0 max-w-full">
          {filteredQuestions.map(({ q, idx }) => {
            const userAns = userAnswers[String(idx)];
            const hasValidKey = Number.isInteger(q.correct) && q.correct! >= 0 && q.correct! < q.options.length;
            const isCorrect = hasValidKey && userAns === q.correct;
            const isSkipped = userAns === undefined || userAns === null;
            const isItemFlagged = flagged.includes(idx);

            const isUnavailable = q.isUnavailable || (!q.q && !q.stem);
            const topicHref = !isUnavailable && hasValidKey && !isCorrect ? missedTopicPracticeLink(q) : null;
            const storedExplanation = q.explain?.trim() && !q.explain.includes('available in the study portal')
              ? q.explain : undefined;

            return (
              <div
                key={`${q.id}-${idx}`}
                className={`border border-[var(--border)] bg-[var(--surface)] rounded-2xl p-3 sm:p-6 flex flex-col gap-4 min-w-0 max-w-full overflow-hidden ${
                  isCorrect
                    ? 'border-s-4 border-s-[var(--success)]'
                    : isSkipped || !hasValidKey
                    ? 'border-s-4 border-s-[var(--text-faint)]'
                    : 'border-s-4 border-s-[var(--danger)]'
                }`}
              >
                {/* Header */}
                <div className="flex items-center justify-between flex-wrap gap-2 min-w-0 max-w-full">
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <span className="text-xs sm:text-sm font-bold text-[var(--text)]">
                      {t('test.questionOf', { current: formatNumber(idx + 1), total: formatNumber(questions.length) })}
                    </span>
                    {q.subject && (
                      <span className="text-[11px] text-[var(--text-faint)] bg-[var(--surface)] px-2 py-0.5 rounded-full border border-[var(--border)]">
                        {q.subject}
                      </span>
                    )}
                    {isItemFlagged && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-amber-500">
                        <Bookmark size={11} fill="currentColor" /> {t('test.flagged')}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    {(() => {
                      const isSprint =
                        attempt.mode === 'sprint' ||
                        (attempt.title && attempt.title.toLowerCase().includes('sprint')) ||
                        (attempt.university && attempt.university.toLowerCase().includes('sprint'));
                      const secCrit = getSectionCriteria(attempt.university, q.subject);
                      const correctLabel = `+${isSprint ? 1 : secCrit.correctMarks}`;
                      const penaltyLabel = isSprint ? '0' : (secCrit.hasPenalty ? `${secCrit.negativePenalty}` : '0');

                      if (!hasValidKey && !isSkipped) {
                        return <span className="text-xs text-[var(--text-muted)]">{t('common.pending')}</span>;
                      }
                      if (isCorrect) {
                        return (
                          <span className="inline-flex items-center gap-1 text-[var(--success)] text-xs font-bold">
                            <CheckCircle size={14} /> {t('test.correct')} (<span className="ltr-nums">{correctLabel}</span>)
                          </span>
                        );
                      }
                      if (isSkipped) {
                        return (
                          <span className="inline-flex items-center gap-1 text-[var(--text-faint)] text-xs">
                            <Clock size={14} /> {t('test.skipped')} (0)
                          </span>
                        );
                      }
                      return (
                        <span className="inline-flex items-center gap-1 text-[var(--danger)] text-xs font-bold">
                          <XCircle size={14} /> {t('test.incorrect')} (<span className="ltr-nums">{penaltyLabel}</span>)
                        </span>
                      );
                    })()}

                    <button
                      type="button"
                      onClick={() => setReportingQuestionId(q.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[var(--border)] text-[11px] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
                      title={t('test.reportQuestion')}
                    >
                      <Flag size={11} />
                      <span>{t('common.report')}</span>
                    </button>
                  </div>
                </div>

                {/* Question Stem or Deleted note */}
                {isUnavailable ? (
                  <div className="p-3 sm:p-4 rounded-xl bg-[var(--surface-hover)] border border-[var(--border)] text-xs sm:text-sm text-[var(--text-muted)] flex items-center gap-2 min-w-0 max-w-full break-words">
                    <AlertTriangle size={16} className="text-[var(--accent)] shrink-0" />
                    <span>Question no longer available in the question bank. Your test score remains intact.</span>
                  </div>
                ) : (
                  <div className="text-sm sm:text-base font-semibold text-[var(--text)] leading-relaxed min-w-0 max-w-full break-words overflow-x-auto">
                    <MathText block>{q.q || q.stem || ''}</MathText>
                  </div>
                )}

                {/* Options Review */}
                {!isUnavailable && Array.isArray(q.options) && q.options.length > 0 && (
                  <div className="flex flex-col gap-2 min-w-0 max-w-full">
                    {q.options.map((optText, optIdx) => {
                      const isOptionCorrect = optIdx === q.correct;
                      const isUserChoice = optIdx === userAns;

                      let optClasses = 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)]';
                      if (isOptionCorrect) {
                        optClasses = 'border-[var(--success)] bg-emerald-500/10 text-[var(--text)]';
                      } else if (isUserChoice && !isOptionCorrect) {
                        optClasses = 'border-[var(--danger)] bg-red-500/10 text-[var(--text)]';
                      }

                      return (
                        <div
                          key={optIdx}
                          className={`flex items-center gap-3 p-2.5 sm:p-3 rounded-xl border text-xs sm:text-sm min-w-0 max-w-full break-words ${optClasses}`}
                        >
                          {/* Letter Badge on EVERY option + Check/X marker */}
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span
                              className={`text-[11px] font-heading font-bold px-1.5 py-0.5 rounded border border-[var(--glass-border)] ${
                                isOptionCorrect
                                  ? 'bg-[var(--success)] text-white'
                                  : isUserChoice
                                  ? 'bg-[var(--danger)] text-white'
                                  : 'glass-pill text-[var(--text-muted)]'
                              }`}
                            >
                              {['A', 'B', 'C', 'D'][optIdx] || String(optIdx + 1)}
                            </span>
                            {isOptionCorrect && (
                              <span className="text-[var(--success)]">
                                <Check size={14} />
                              </span>
                            )}
                            {isUserChoice && !isOptionCorrect && (
                              <span className="text-[var(--danger)]">
                                <X size={14} />
                              </span>
                            )}
                          </div>

                          <div className="flex-1 min-w-0 break-words overflow-x-auto">
                            <MathText>{optText}</MathText>
                          </div>

                          {isOptionCorrect && (
                            <span className="text-[10px] sm:text-[11px] font-bold text-[var(--success)] shrink-0 hidden xs:inline">
                              {t('test.correctAnswer')}
                            </span>
                          )}
                          {isUserChoice && !isOptionCorrect && (
                            <span className="text-[10px] sm:text-[11px] font-bold text-[var(--danger)] shrink-0 hidden xs:inline">
                              {t('test.yourAnswer')}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Explanation: ONLY show if saved explanation exists and is not the placeholder */}
                {storedExplanation && (
                  <div className="p-3 sm:p-4 rounded-xl bg-[var(--surface-hover)] border border-[var(--border)] text-xs sm:text-sm leading-relaxed text-[var(--text)] min-w-0 max-w-full break-words overflow-x-auto">
                    <p className="text-[10px] sm:text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider mb-1">
                      {t('test.explanation')}
                    </p>
                    <div dir="ltr"><MathText block>{storedExplanation}</MathText></div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {hasValidKey && !isUnavailable && (
                    <button
                      type="button"
                      className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-full border border-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] motion-safe:transition-transform motion-safe:active:scale-95"
                      onClick={() => navigate('/dashboard/ai', {
                        state: createPracticeMentorHandoff({
                          question: q.q || q.stem || '',
                          choices: q.options,
                          selectedIndex: userAns,
                          correctIndex: q.correct,
                          explanation: storedExplanation,
                          returnTo: location.pathname + location.search,
                        }),
                      })}
                    >
                      <Bot size={14} aria-hidden="true" />
                      <span>{t('test.explainAnswer')}</span>
                    </button>
                  )}
                  {topicHref && (
                    <Link
                      to={topicHref}
                      className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-full border border-[var(--border)] px-3.5 py-2 text-xs font-semibold text-[var(--text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] motion-safe:transition-transform motion-safe:active:scale-95"
                    >
                      <BookOpen size={14} aria-hidden="true" /> <span>{t('test.practiceTopic')}</span>
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => setReportingQuestionId(q.id)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 py-2 text-xs text-[var(--text-muted)] underline-offset-4 hover:underline focus-visible:underline"
                  >
                    <Flag size={12} aria-hidden="true" /> {t('common.report')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ── REPORT ISSUE MODAL ── */}
      {reportingQuestionId && (
        <div className="fixed inset-0 z-50 overlay-blur bg-black/60 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl text-[var(--text)]">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--border)]">
              <h3 className="font-bold text-sm" style={{ fontFamily: 'var(--font-heading)' }}>
                {t('test.reportQuestion')}
              </h3>
              <button
                type="button"
                onClick={() => setReportingQuestionId(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text)] text-xs cursor-pointer"
              >
                {t('common.close')}
              </button>
            </div>

            {reportSuccess ? (
              <div className="py-6 text-center space-y-2">
                <CheckCircle2 className="mx-auto text-[var(--accent)]" size={32} />
                <p className="text-sm font-semibold">{t('test.reportSubmitted')}</p>
              </div>
            ) : (
              <div className="space-y-3 text-xs text-start">
                <div>
                  <label className="block font-semibold mb-1 text-[var(--text)]">{t('commons.reportReason')}</label>
                  <select
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value)}
                    className="w-full p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)]"
                  >
                    <option value="wrong_key">{t('test.correctAnswer')}</option>
                    <option value="broken_math">Math / LaTeX</option>
                    <option value="unclear">{t('common.somethingWrong')}</option>
                    <option value="other">{t('common.report')}</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold mb-1 text-[var(--text)]">{t('common.optional')}</label>
                  <textarea
                    rows={3}
                    value={reportComment}
                    onChange={(e) => setReportComment(e.target.value)}
                    placeholder={t('commons.reportReason')}
                    className="w-full p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] resize-none"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setReportingQuestionId(null)}
                    className="btn-outline px-3 py-1.5 rounded-xl text-xs cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={reporting}
                    onClick={async () => {
                      if (!user || reporting) return;
                      setReporting(true);
                      try {
                        await reportQuestion({
                          questionId: reportingQuestionId,
                          reason: reportReason,
                          comment: reportComment,
                          userId: user.uid,
                          userEmail: user.email || '',
                        });
                        setReportSuccess(true);
                        setTimeout(() => {
                          setReportingQuestionId(null);
                          setReportSuccess(false);
                          setReportComment('');
                        }, 1400);
                      } catch (err) {
                        console.warn('Report error:', err);
                      } finally {
                        setReporting(false);
                      }
                    }}
                    className="relative overflow-hidden btn-red px-4 py-1.5 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <span>{reporting ? t('common.submitting') : t('common.submit')}</span>
                    {reporting && <ButtonLineLoader />}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
