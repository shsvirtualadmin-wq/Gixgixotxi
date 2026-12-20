import { latestCompletedPractice, practiceMissedCount, practiceReviewUrl } from '@/utils/resultsStudyFocus';
import { practiceRun, summarize } from '@/utils/studyReview';
import { StudyReview } from '@/components/dashboard/StudyReview';
import { isScoredPracticeAttempt } from '@/utils/practiceAttemptLifecycle';
import { useEffect, useState, useCallback, useRef } from 'react';
import { collection, query, where, orderBy, getDocs, limit, startAfter, type DocumentSnapshot } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/contexts/AuthContext';
import { GlassCard } from '@/components/ui/GlassCard';
import { LineLoader } from '@/components/ui/LineLoader';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Button } from '@/components/ui/Button';
import { BookOpen, CheckCircle, Clock, ArrowRight, RefreshCw, BarChart2, Trophy, Target, RotateCcw } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { AttemptDoc } from '@/types/index';
import { getMyTestAttempts, type AmbassadorTestAttempt } from '@/services/ambassadorTestService';
import { showApiToast } from '@/lib/api';
import { PdfDownloadButton } from '@/components/drill/PdfDownloadButton';
import { AdSlot } from '@/components/AdSlot';
import { useLanguage } from '@/contexts/LanguageContext';

function getTimestampSeconds(val: unknown): number {
  if (!val || typeof val !== 'object') return 0;
  if ('seconds' in val && typeof (val as { seconds: unknown }).seconds === 'number') {
    return (val as { seconds: number }).seconds;
  }
  return 0;
}

function toTimestampDate(val: unknown): Date | null {
  if (!val) return null;
  if (typeof val === 'object' && val !== null) {
    if ('toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
      return new Date((val as { toMillis: () => number }).toMillis());
    }
    if ('seconds' in val && typeof (val as { seconds: number }).seconds === 'number') {
      return new Date((val as { seconds: number }).seconds * 1000);
    }
  } else if (typeof val === 'string') {
    const parsed = Date.parse(val);
    if (!Number.isNaN(parsed)) return new Date(parsed);
  }
  return null;
}

function formatDurationLabel(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export function ResultsListPage() {
  const { user, profile, isAdmin, isGuest } = useAuth();
  const { t, formatNumber, formatDate } = useLanguage();
  const navigate = useNavigate();

  const [attempts, setAttempts] = useState<AttemptDoc[]>([]);
  const [grandLineAttempts, setGrandLineAttempts] = useState<AmbassadorTestAttempt[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [lastDoc, setLastDoc] = useState<DocumentSnapshot | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<{ code?: string; message: string; path?: string } | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const studentFallbackName =
    profile?.displayName?.trim() ||
    profile?.username?.trim() ||
    user?.displayName?.trim() ||
    (user?.email ? user.email.split('@')[0] : '') ||
    'Student';

  const [params, setParams] = useSearchParams();
  const requested = params.get('view') || 'all';
  const view = ['practice', 'grand', 'review'].includes(requested) ? requested : 'all';
  const [grandLoading, setGrandLoading] = useState(true);
  const [grandError, setGrandError] = useState(false);
  const generation = useRef(0);
  const loadAttempts = useCallback(async () => {
    if (!user) return;
    const id = ++generation.current;
    setLoading(true);
    setError(null);
    setGrandError(false);
    setGrandLoading(true);
    setGrandLineAttempts([]);
    setAttempts([]);
    setHasMore(false);
    setLastDoc(null);
    void getMyTestAttempts().then(list => {
      if (generation.current === id) setGrandLineAttempts(list);
    }).catch(() => {
      if (generation.current === id) setGrandError(true);
    }).finally(() => {
      if (generation.current === id) setGrandLoading(false);
    });
    try {
      let docs: AttemptDoc[];
      if (isGuest || user.uid.startsWith('guest_')) {
        const response = await fetch('/api/auth/guest/attempts', { credentials: 'include' });
        const result = await response.json();
        if (!response.ok || !Array.isArray(result.attempts)) throw new Error('Could not load practice history');
        docs = result.attempts.filter((a: AttemptDoc & {testId?: string}) => !a.testId);
      } else {
        const mine = where('userId', '==', user.uid);
        const attemptsRef = collection(db, 'attempts');
        const snap = await getDocs(query(attemptsRef, mine, orderBy('createdAt', 'desc'), limit(20)))
          .catch(() => getDocs(query(attemptsRef, mine, limit(20))));
        if (generation.current !== id) return;
        docs = snap.docs.map(d => ({ id: d.id, ...d.data() } as AttemptDoc));
        docs.sort((a,b) => getTimestampSeconds(b.createdAt) - getTimestampSeconds(a.createdAt));
        setLastDoc(snap.docs[snap.docs.length - 1] ?? null);
        setHasMore(snap.docs.length === 20);
      }
      if (generation.current === id) setAttempts(docs.filter(a => a.status === 'abandoned' || isScoredPracticeAttempt(a)));
    } catch (err) {
      if (generation.current === id) setError({message: err instanceof Error ? err.message : 'Failed to load test history'});
    } finally {
      if (generation.current === id) setLoading(false);
    }
  }, [user, isGuest]);

  const handleLoadMore = useCallback(async () => {
    if (!user || !lastDoc || loadingMore) return;
    const id = generation.current;
    setLoadingMore(true);
    try {
      const q = query(
        collection(db, 'attempts'),
        where('userId', '==', user.uid),
        orderBy('createdAt', 'desc'),
        startAfter(lastDoc),
        limit(20)
      );
      const snap = await getDocs(q);
      if (id !== generation.current) return;
      const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() } as AttemptDoc));
      const filtered = docs.filter((a) => a.status === 'abandoned' || isScoredPracticeAttempt(a));
      setAttempts((prev) => {
        const existingIds = new Set(prev.map((a) => a.id));
        const nextItems = filtered.filter((a) => !existingIds.has(a.id));
        return [...prev, ...nextItems];
      });
      setLastDoc(snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null);
      setHasMore(snap.docs.length === 20);
    } catch (err) {
      if (id === generation.current) { setHasMore(false); setError({message: 'Could not load older results'}); }
    } finally {
      setLoadingMore(false);
    }
  }, [user, lastDoc, loadingMore]);

  useEffect(() => {
    void loadAttempts();
    return () => { generation.current++; };
  }, [loadAttempts]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore || loadingMore || loading) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasMore && !loadingMore && !loading) {
          void handleLoadMore();
        }
      },
      { rootMargin: '200px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, loadingMore, loading, handleLoadMore, view, grandLoading, attempts.length]);

  const review = view === 'review';
  const exam = view === 'grand' ? '' : params.get('exam') || '';
  const filteredAttempts = exam ? attempts.filter(a => a.university === exam) : attempts;
  const practice = view === 'grand' ? [] : review
    ? filteredAttempts.filter(a => a.status === 'completed' && practiceMissedCount(a) > 0)
    : filteredAttempts;
  const grand = exam || review || view === 'practice' ? [] : grandLineAttempts;
  const showGrand = !exam && !review && view !== 'practice';
  const waiting = (view !== 'grand' && loading) || (showGrand && grandLoading);
  const canLoad = view !== 'grand' && hasMore;
  const resultUrl = (id: string) => practiceReviewUrl(id, review ? 'mistakes' : undefined);
  const failed = (view !== 'grand' && error) || (showGrand && grandError);
  const scoredAttempts = practice.filter(isScoredPracticeAttempt);
  const latest = view !== 'grand' && !loading && !error
    ? latestCompletedPractice(review ? practice : filteredAttempts) : null;
  const focusTopics = latest ? summarize(practiceRun(latest).items) : [];
  const focusTopic = focusTopics.find(({ name, total, right }) => name !== 'General' && right < total);
  const focusLabel = focusTopic?.name || (latest?.chapter !== 'all' ? latest?.chapter : undefined) ||
    (latest?.subject !== 'Any' ? latest?.subject : undefined);
  const missed = latest ? Math.max(practiceMissedCount(latest), focusTopics.reduce((sum, t) => sum + t.total - t.right, 0)) : 0;
  const totalTests = scoredAttempts.length + grand.length;
  const sumPercentages =
    scoredAttempts.reduce((sum, a) => sum + (a.percentage ?? 0), 0) +
    grand.reduce((sum, a) => sum + (a.percentage ?? 0), 0);
  const avgScorePercentage = totalTests > 0 ? Math.round(sumPercentages / totalTests) : 0;
  const totalQuestionsSolved =
    scoredAttempts.reduce((sum, a) => sum + (a.correctAnswers ?? 0), 0) +
    grand.reduce((sum, a) => sum + (a.score ?? 0), 0);

  return (
    <div className="study-results w-full min-w-0" style={{ maxWidth: 960, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div className="text-start">
          <h1 className="font-display" style={{ fontSize: 26, fontWeight: 800, color: 'var(--text)', letterSpacing: '-0.02em' }}>
            {t('test.resultsTitle')}
          </h1>
          <p style={{ fontSize: 14, color: 'var(--text-muted)' }}>
            See your scores, review missed questions, and decide what to practise next.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button variant="secondary" size="sm" onClick={loadAttempts} loading={loading} successText={!loading && !error ? "✓" : undefined}>
            <RefreshCw size={14} /> {t('common.refresh')}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => navigate('/grand-line')}>
            {t('nav.grandLine')}
          </Button>
          <Button variant="primary" size="sm" onClick={() => navigate('/dashboard/practice')}>
            {t('dashboard.startPractice')}
          </Button>
        </div>
      </div>

      {latest && (
        <section aria-labelledby="practice-focus-title" className="min-w-0 rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 space-y-3 [overflow-wrap:anywhere]">
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-[var(--accent-text)]">
            <Target size={17} aria-hidden="true" />
            <h2 id="practice-focus-title" className="font-heading text-base font-bold">What to practise next</h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div>
              <p className="font-semibold text-[var(--text)]">
                {missed > 0 ? (focusLabel ? `Review ${focusLabel}` : 'Review your missed questions') : 'Review your latest practice result'}
              </p>
              <p className="text-sm text-[var(--text-muted)]">
                {[latest.university, latest.title || latest.subject].filter(Boolean).join(' · ') || t('nav.practice')}
                {typeof latest.percentage === 'number' && Number.isFinite(latest.percentage) ? ` · ${formatNumber(latest.percentage)}%` : ''}
                {missed > 0 ? ` · ${formatNumber(missed)} missed or skipped` : ''}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {missed > 0 && (
                <Button variant="primary" size="sm" onClick={() => navigate(practiceReviewUrl(latest.id, 'retry'))}>
                  <RotateCcw size={14} aria-hidden="true" /> Retry missed questions
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={() => navigate(practiceReviewUrl(latest.id, missed ? 'mistakes' : undefined))}>
                {missed ? 'Review mistakes' : 'View result'}
              </Button>
            </div>
          </div>
        </section>
      )}
      {user && <details className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 space-y-3 text-sm min-w-0 [overflow-wrap:anywhere]" open={params.has('study')}
        onToggle={e => {
          const open = e.currentTarget.open;
          if (open === params.has('study')) return;
          const next = new URLSearchParams(params);
          if (open) next.set('study','plan');
          else next.delete('study');
          setParams(next,{replace:true});
        }}>
        <summary className="font-bold cursor-pointer min-h-11 py-3">Study plan · Progress · Mistake vault</summary>
        {params.has('study') && !loading && <StudyReview key={user.uid} uid={user.uid} attempts={attempts} name={studentFallbackName} />}
      </details>}
      {view !== 'grand' && <label className="text-sm font-semibold">Practice exam
        <select className="mt-1 block w-full rounded-xl border border-[var(--border)] min-h-11 px-3 bg-[var(--surface)] text-[var(--text)]" value={exam} onChange={e=>{
          const next = new URLSearchParams(params);
          if (e.target.value) next.set('exam',e.target.value);
          else next.delete('exam');
          setParams(next);
        }}>
          <option value="">All exams</option>
          {[...new Set([exam,...attempts.map(a=>a.university)])].filter(Boolean).map(u=><option key={u}>{u}</option>)}
        </select>
      </label>}
      <div className="flex flex-wrap gap-2" role="group"  aria-label={t('test.resultsTitle')}>
        {Object.entries({all: t('common.all'), practice: t('nav.practice'), grand: t('nav.grandLine'), review: 'Review missed'}).map(([key,label]) => (
          <button type="button" key={key} aria-pressed={key === view}
            className="min-h-11 rounded-xl border border-[var(--border)] px-3 py-2 text-sm font-semibold aria-pressed:bg-[var(--surface-2)] aria-pressed:border-[var(--accent)] aria-pressed:text-[var(--accent-text)] motion-safe:active:scale-95 transition-transform motion-reduce:transition-none"
            onClick={() => setParams(prev => {
              const next = new URLSearchParams(prev);
              if (key === 'all') next.delete('view');
              else next.set('view',key);
              return next;
            }, {preventScrollReset:true})}>{label}</button>
        ))}
      </div>
      {failed && <ErrorState title={t('common.somethingWrong')} error={(view !== 'grand' && error) || {message:'Could not load Grand Line results'}} onRetry={loadAttempts} />}
      {waiting && <LineLoader context="results" variant="section" />}
      {/* Aggregate Stats Bar */}
      <div
        className="grid grid-cols-1 min-[480px]:grid-cols-3 gap-2 [&>*]:min-w-0 max-[479px]:[&>*]:flex max-[479px]:[&>*]:items-center max-[479px]:[&>*]:justify-between max-[479px]:[&>*]:gap-3"
      >
        <GlassCard style={{ padding: 'clamp(12px, 2vw, 20px)', overflowWrap: 'anywhere', boxShadow: 'none', background: 'var(--surface)', border: '1px solid var(--border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', color: 'var(--text-muted)', marginBottom: 8 }}>
            <BarChart2 size={16} />
            <span style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('dashboard.testsCompleted')}</span>
          </div>
          <span className="font-display tabular-nums ltr-nums" style={{ fontSize: 'clamp(20px, 5vw, 32px)', fontWeight: 800, color: 'var(--text)' }}>
            {waiting || (failed && !totalTests) ? '—' : formatNumber(totalTests)}
          </span>
        </GlassCard>

        <GlassCard style={{ padding: 'clamp(12px, 2vw, 20px)', overflowWrap: 'anywhere', boxShadow: 'none', background: 'var(--surface)', border: '1px solid var(--border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', color: 'var(--text-muted)', marginBottom: 8 }}>
            <CheckCircle size={16} />
            <span style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{view === 'grand' ? t('dashboard.accuracy') : 'Avg. score'}</span>
          </div>
          <span
            className="font-display tabular-nums ltr-nums"
            style={{
              fontSize: 'clamp(20px, 5vw, 32px)',
              fontWeight: 800,
              color: avgScorePercentage >= 70 ? 'var(--success)' : avgScorePercentage >= 40 ? 'var(--warning)' : 'var(--danger)',
            }}
          >
            {totalTests ? `${formatNumber(avgScorePercentage)}%` : '—'}
          </span>
        </GlassCard>

        <GlassCard style={{ padding: 'clamp(12px, 2vw, 20px)', overflowWrap: 'anywhere', boxShadow: 'none', background: 'var(--surface)', border: '1px solid var(--border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', color: 'var(--text-muted)', marginBottom: 8 }}>
            <Clock size={16} />
            <span style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('test.correct')}</span>
          </div>
          <span className="font-display tabular-nums ltr-nums" style={{ fontSize: 'clamp(20px, 5vw, 32px)', fontWeight: 800, color: 'var(--danger)' }}>
            {waiting || !totalTests ? '—' : formatNumber(totalQuestionsSolved)}
          </span>
        </GlassCard>
      </div>

      {canLoad && <p className="-mt-2 text-xs text-[var(--text-muted)]">Totals reflect the results loaded below.</p>}

      {/* Attempts List */}
      {practice.length + grand.length === 0 && !canLoad ? waiting || failed ? null : (
        <EmptyState
          icon={<BookOpen size={40} className="text-[var(--accent-text)]" />}
          title={review ? "No missed questions" : t('test.noResultsYet')}
          description={review ? "Incorrect and skipped practice questions appear here." : t('dashboard.noRecentAttempts')}
          actionLabel={t('dashboard.startPractice')}
          onAction={() => navigate('/dashboard/practice')}
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          {grand.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Trophy size={16} className="text-[var(--accent-text)]" />
                <h2 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>
                  {t('nav.grandLine')} (<span className="ltr-nums">{formatNumber(grand.length)}</span>)
                </h2>
              </div>

              {grand.map((glAtt) => {
                const pct = glAtt.percentage ?? 0;
                const score = glAtt.score ?? 0;
                const total = glAtt.totalQuestions ?? 0;
                const parsedDate = toTimestampDate(glAtt.submittedAt);
                const dateStr = parsedDate
                  ? formatDate(parsedDate, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
                  : t('common.today');

                return (
                  <GlassCard
                    key={glAtt.id || glAtt.testId}
                    style={{
                      padding: '18px 24px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 16,
                      cursor: 'pointer',
                      borderInlineStart: `4px solid ${pct >= 70 ? 'var(--success)' : pct >= 40 ? 'var(--warning)' : 'var(--danger)'}`,
                    }}
                    onClick={() => navigate(`/grand-line/test/${glAtt.testId}/run?mode=result`)}
                    hover
                  >
                    <div style={{ minWidth: 0, flex: '1 1 240px' }} className="text-start">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
                        <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>
                          {glAtt.testTitle || t('nav.grandLine')}
                        </h3>
                        <span
                          style={{
                            fontSize: 11,
                            padding: '2px 8px',
                            borderRadius: 999,
                            background: 'var(--surface-hover)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          {glAtt.subject || t('nav.practice')}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: 'var(--text-faint)', flexWrap: 'wrap' }}>
                        <span>{dateStr}</span>
                        <span>·</span>
                        <span className="ltr-nums">
                          {formatNumber(score)} / {formatNumber(total)} {t('test.correct')}
                        </span>
                        <span>·</span>
                        <span className="ltr-nums">{formatDurationLabel(glAtt.timeTakenSeconds)}</span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                      <div style={{ textAlign: 'end', marginInlineEnd: 4 }}>
                        <div
                          className="font-display tabular-nums ltr-nums"
                          style={{
                            fontSize: 22,
                            fontWeight: 800,
                            color: pct >= 70 ? 'var(--success)' : pct >= 40 ? 'var(--warning)' : 'var(--danger)',
                          }}
                        >
                          {formatNumber(pct)}%
                        </div>
                        <span className="ltr-nums" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {formatNumber(score)} / {formatNumber(total)}
                        </span>
                      </div>

                      <PdfDownloadButton
                        variant="secondary"
                        label="PDF"
                        className="text-xs py-2 px-3 min-h-11 font-semibold"
                        onDownload={async (onProgress, signal) => {
                          if (!glAtt.testId) return;
                          const { downloadDrillResultPdfByTestId } = await import(
                            '@/utils/testPdfExporter'
                          );
                          await downloadDrillResultPdfByTestId(
                            glAtt.testId,
                            glAtt,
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
                          variant="outline"
                          label="Answer Key"
                          className="text-xs py-2 px-3 min-h-11 font-semibold border-[var(--success-border)] text-[var(--success)] hover:bg-[var(--success-bg)]"
                          onDownload={async (onProgress, signal) => {
                            if (!glAtt.testId) return;
                            const { downloadDrillResultPdfByTestId } = await import(
                              '@/utils/testPdfExporter'
                            );
                            await downloadDrillResultPdfByTestId(
                              glAtt.testId,
                              glAtt,
                              studentFallbackName,
                              onProgress,
                              signal,
                              true
                            );
                            showApiToast('Answer Key PDF downloaded successfully!', 'success');
                          }}
                        />
                      )}

                      <Button
                        variant="primary"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/grand-line/test/${glAtt.testId}/run?mode=result`);
                        }}
                      >
                        {t('test.viewResults')} <ArrowRight size={13} className="rtl-mirror" />
                      </Button>
                    </div>
                  </GlassCard>
                );
              })}
            </div>
          )}

          {(practice.length > 0 || canLoad) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {grand.length > 0 && (
                <h2 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)' }} className="text-start">
                  {t('dashboard.recentAttempts')} (<span className="ltr-nums">{formatNumber(practice.length)}</span>)
                </h2>
              )}
              {practice.map((att) => {
                const parsedDate = toTimestampDate(att.abandonedAt ?? att.createdAt);
                const dateStr = parsedDate
                  ? formatDate(parsedDate, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
                  : t('common.today');

                if (att.status === 'abandoned') {
                  return (
                    <GlassCard key={att.id} style={{ padding: '18px 24px' }}>
                      <h3 className="font-semibold text-[var(--text)]">{att.title || att.subject || t('nav.practice')}</h3>
                      <p className="text-sm text-[var(--text-muted)]">{t('test.attemptIncomplete')} · {dateStr}</p>
                    </GlassCard>
                  );
                }

                const pct = att.percentage ?? 0;
                const score = att.score ?? 0;
                const total = att.totalQuestions ?? 0;

                return (
                  <GlassCard
                    key={att.id}
                    style={{
                      padding: '18px 24px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 16,
                      cursor: 'pointer',
                      borderInlineStart: `4px solid ${pct >= 70 ? 'var(--success)' : pct >= 40 ? 'var(--warning)' : 'var(--danger)'}`,
                    }}
                    onClick={() => navigate(resultUrl(att.id))}
                    hover
                  >
                    <div className="text-start">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                        <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>
                          {att.subject ?? t('nav.practice')}
                        </h3>
                        {att.university && (
                          <span
                            style={{
                              fontSize: 11,
                              padding: '2px 8px',
                              borderRadius: 999,
                              background: 'var(--surface-hover)',
                              color: 'var(--text-muted)',
                            }}
                          >
                            {att.university}
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 12, color: 'var(--text-faint)' }}>
                        <span>{dateStr}</span>
                        <span>·</span>
                        <span className="ltr-nums">
                          {formatNumber(att.correctAnswers ?? 0)} {t('test.correct')} / {formatNumber(att.wrongAnswers ?? 0)} {t('test.incorrect')}
                        </span>
                        {att.timeTakenSeconds && (
                          <>
                            <span>·</span>
                            <span className="ltr-nums">{formatNumber(Math.round(att.timeTakenSeconds / 60))} min</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                      <div style={{ textAlign: 'end' }}>
                        <div
                          className="font-display tabular-nums ltr-nums"
                          style={{
                            fontSize: 22,
                            fontWeight: 800,
                            color: pct >= 70 ? 'var(--success)' : pct >= 40 ? 'var(--warning)' : 'var(--danger)',
                          }}
                        >
                          {formatNumber(pct)}%
                        </div>
                        <span className="ltr-nums" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {formatNumber(score)} / {formatNumber(att.maxMarks ?? total)}
                        </span>
                      </div>

                      <Button variant="secondary" size="sm" onClick={(event) => { event.stopPropagation(); navigate(resultUrl(att.id)); }}>
                        {t('test.reviewAnswers')} <ArrowRight size={13} className="rtl-mirror" />
                      </Button>
                    </div>
                  </GlassCard>
                );
              })}

              {canLoad && (review && !practice.length
                ? <Button variant="secondary" loading={loadingMore} onClick={handleLoadMore}>{t('common.loadMore')}</Button>
                : <div ref={sentinelRef} style={{ height: 24, width: '100%' }} />)}
              {loadingMore && (
                <div style={{ padding: '12px 0' }}>
                  <LineLoader variant="inline" context="results" message={t('common.loading')} />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Admin-configured result_below ad slot (hidden for Pro/Plus with ad-free ON) */}
      <AdSlot slotId="result_below" instanceKey="results-list" wrapperClassName="pt-2 pb-4" />
    </div>
  );
}

export default ResultsListPage;
