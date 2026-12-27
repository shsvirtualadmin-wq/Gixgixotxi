import { arenaScoreText } from '@/utils/arenaDisplayMarks';
import { WeeklyArenaCalendar } from '@/components/arena/WeeklyArenaCalendar';
import { arenaEvent } from '@/lib/arenaEvents';
import { ArenaPodium } from '@/components/arena/ArenaPodium';
import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useUserProfile } from '@/hooks/useUserProfile';
import { PageMeta } from '@/components/ui/PageMeta';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { BoardlyAvatar } from '@/components/ui/BoardlyAvatar';
import {
  Compass,
  Trophy,
  Search,
  Info,
  AlertCircle,
  Play,
  CheckCircle2,
  Eye,
  Clock,
  Calendar,
} from 'lucide-react';
import {
  computeScorePercentage,
  getAllPublicGrandLineTests,
  getAllGrandLineTestsForAdmin,
  getMyTestAttempts,
  getTestLeaderboard,
  type AmbassadorTestAttempt,
  type AmbassadorTestDoc,
  type PublicLeaderboardEntry,
} from '@/services/ambassadorTestService';
import { showApiToast } from '@/lib/api';
import { GRAND_LINE_NAME, NAKAMA_CAPTAINS_NAME } from '@/constants/branding';
import { useAuthGate } from '@/contexts/AuthGateContext';
import { routes } from '@/utils/routes';
import { PdfDownloadButton } from '@/components/drill/PdfDownloadButton';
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
import { AdSlot } from '@/components/AdSlot';
import { sanitizeUserErrorMessage } from '@/utils/safeErrorMessage';

function formatTimeTaken(seconds?: number): string {
  const sec = Math.max(0, Math.round(Number(seconds || 0)));
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  if (mins <= 0) return `${rem}s`;
  return `${mins}m ${rem}s`;
}

export function GrandLinePage() {
  const { user, isAdmin } = useAuth();
  const { profile } = useUserProfile();
  const { requireAuth } = useAuthGate();
  const navigate = useNavigate();
  const nowMs = useServerSyncedClock(1000);

  useEffect(()=>{ arenaEvent('arena_visit'); },[]);
  const [tests, setTests] = useState<AmbassadorTestDoc[]>([]);
  const [myAttemptsMap, setMyAttemptsMap] = useState<Record<string, AmbassadorTestAttempt>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [search, setSearch] = useState('');
  const [displayCount,setDisplayCount]=useState(28);
  const [subjectFilter, setSubjectFilter] = useState('all');

  // Selected test for leaderboard preview
  const [activeLeaderboardTestId, setActiveLeaderboardTestId] = useState<string | null>(null);
  const [leaderboard, setLeaderboard] = useState<PublicLeaderboardEntry[]>([]);
  const [loadingLeaderboard, setLoadingLeaderboard] = useState(false);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);
  const [leaderboardRetryCount, setLeaderboardRetryCount] = useState(0);
  const [bannerError, setBannerError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setLoadError(null);
      try {
        let data: AmbassadorTestDoc[] = [];
        if (isAdmin) {
          data = await getAllGrandLineTestsForAdmin();
          if (data.length === 0) {
            data = await getAllPublicGrandLineTests();
          }
        } else {
          data = await getAllPublicGrandLineTests();
        }
        if (!active) return;
        setTests(data);
        if (data.length > 0) {
          setActiveLeaderboardTestId((prev) => prev || data[0].id);
        }
      } catch (err: any) {
        if (active) {
          setLoadError(
            sanitizeUserErrorMessage(
              err,
              'Something went wrong. Please try again.',
              'GrandLinePage.load'
            )
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [retryCount, isAdmin]);

  // Load current student's attempts and map by testId
  useEffect(() => {
    let active = true;
    if (!user) {
      setMyAttemptsMap({});
      return;
    }
    getMyTestAttempts()
      .then((attempts) => {
        if (!active) return;
        const map: Record<string, AmbassadorTestAttempt> = {};
        for (const att of attempts) {
          if (att.testId && !map[att.testId]) {
            map[att.testId] = att;
          }
        }
        setMyAttemptsMap(map);
      })
      .catch((err) => {
        console.warn('Error loading student attempts:', err);
      });
    return () => {
      active = false;
    };
  }, [user]);

  // Load leaderboard when active test changes. Clear the previous test's rows
  // immediately so counts and empty/error states always belong to the selected test.
  useEffect(() => {
    if (!activeLeaderboardTestId) {
      setLeaderboard([]);
      setLeaderboardError(null);
      setLoadingLeaderboard(false);
      return;
    }
    const selectedTestId = activeLeaderboardTestId;
    let active = true;
    setLeaderboard([]);
    setLeaderboardError(null);
    async function loadBoard() {
      setLoadingLeaderboard(true);
      try {
        const board = await getTestLeaderboard(selectedTestId);
        if (active) setLeaderboard(board);
      } catch (err) {
        console.warn('Error loading leaderboard:', err);
        if (active) {
          setLeaderboardError('We could not load this leaderboard. Check your connection and try again.');
        }
      } finally {
        if (active) setLoadingLeaderboard(false);
      }
    }
    loadBoard();
    return () => {
      active = false;
    };
  }, [activeLeaderboardTestId, leaderboardRetryCount]);

  const handleStartTestClick = (test: AmbassadorTestDoc) => {
    setBannerError(null);
    const currentStatus = computeGrandLineTestStatus(test, nowMs);
    if (currentStatus !== 'live') {
      const msg =
        currentStatus === 'scheduled'
          ? `This test is scheduled to start on ${formatPktDateTime(test.startAt) || 'its scheduled time'}.`
          : 'This test has ended and can no longer be started.';
      setBannerError(msg);
      showApiToast(msg, 'error');
      return;
    }

    if (!user) {
      requireAuth(
        `take "${test.title}" on Boardly Arena`,
        undefined,
        `/grand-line/test/${test.id}/run`
      );
      return;
    }

    sessionStorage.setItem(
      `grandline_taker_${test.id}`,
      JSON.stringify({
        name:
          profile?.displayName ||
          user.displayName ||
          user.email?.split('@')[0] ||
          'Student',
        email: user.email || '',
        entryTest: 'General Prep',
      })
    );
    navigate(routes.grandLineTestRun(test.id));
  };

  const filteredTests = tests.filter((t) => {
    const status = computeGrandLineTestStatus(t, nowMs);
    if (status === 'draft' && !isAdmin) {
      return false;
    }
    if (subjectFilter !== 'all' && t.subject.toLowerCase() !== subjectFilter.toLowerCase()) {
      return false;
    }
    if (search.trim()) {
      const term = search.toLowerCase();
      const author = (t.creatorName || t.captainName || '').toLowerCase();
      return (
        t.title.toLowerCase().includes(term) ||
        author.includes(term) ||
        t.subject.toLowerCase().includes(term)
      );
    }
    return true;
  });

  // Keep active sessions first and nearest future registration ahead of old papers.
  const order = (test: AmbassadorTestDoc) => {
    const status = computeGrandLineTestStatus(test, nowMs);
    return status === 'live' ? 0 : status === 'scheduled' ? Number(test.startAt || 1) : Infinity;
  };
  filteredTests.sort((a,b) => order(a)-order(b));

  const activeTest = tests.find((t) => t.id === activeLeaderboardTestId);
  const liveTestsCount = tests.filter((t) => computeGrandLineTestStatus(t, nowMs) === 'live').length;
  const scheduledTestsCount = tests.filter((t) => computeGrandLineTestStatus(t, nowMs) === 'scheduled').length;

  const featuredTest = loading || loadError ? undefined : (
    filteredTests.find(test => !myAttemptsMap[test.id] && computeGrandLineTestStatus(test, nowMs) === 'live') ??
    filteredTests.find(test => !myAttemptsMap[test.id] && computeGrandLineTestStatus(test, nowMs) === 'scheduled')
  );

  return (
    <>
      <PageMeta
        title={`${GRAND_LINE_NAME} — Open Public Tests & National Leaderboard | Boardly`}
        description={`Challenge verified entrance exam mock tests authored by ${NAKAMA_CAPTAINS_NAME}. Open to all students with real-time tie-broken rankings.`}
        canonicalPath="/grand-line"
      />

      <div className="pb-20 boardly-container page-enter overflow-x-hidden">
        <section className="relative pt-7 sm:pt-10 pb-7 sm:pb-9">
          <div className="absolute inset-x-0 top-0 h-56 -z-10 pointer-events-none hidden rounded-b-[36px]" />
          <div className="max-w-6xl mx-auto">
            <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6">
              <div className="max-w-2xl">
                <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-accent-text">
                  <span className="h-2 w-2 rounded-full bg-accent animate-pulse" />
                  Public testing arena
                </div>
                <h1 className="mt-4 text-[2.15rem] sm:text-5xl font-extrabold tracking-[-0.045em] leading-[1.05] text-[var(--text)]">The {GRAND_LINE_NAME}</h1>
                <p className="mt-3 max-w-xl text-sm sm:text-base leading-relaxed text-[var(--muted)]">Take timed mock tests by {NAKAMA_CAPTAINS_NAME}, sharpen your accuracy and see how you rank against students across Pakistan.</p>
                <div className="mt-5 flex flex-wrap items-center gap-2.5">
                  <Link to="/grand-line/about" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-semibold text-[var(--text)] hover:border-accent/40 hover:text-accent-text transition-colors"><Info size={15} /> How it works</Link>
                  <Link to="/examiner/apply" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-bold text-white hover:bg-accent-hover transition-colors">Become an examiner <Play size={14} /></Link>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 sm:gap-3 lg:w-[390px] shrink-0">
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-2 sm:p-4 min-w-0 [overflow-wrap:anywhere]"><div className="text-xl sm:text-3xl font-extrabold tracking-tight text-[var(--text)] tabular-nums">{tests.length}</div><div className="mt-1 text-[10px] sm:text-xs font-medium text-[var(--muted)]">Total tests</div></div>
                <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] p-2 sm:p-4 min-w-0 [overflow-wrap:anywhere]"><div className="text-xl sm:text-3xl font-extrabold tracking-tight text-emerald-600 tabular-nums">{liveTestsCount}</div><div className="mt-1 text-[10px] sm:text-xs font-medium text-[var(--muted)]">Live now</div></div>
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-2 sm:p-4 min-w-0 [overflow-wrap:anywhere]"><div className="text-xl sm:text-3xl font-extrabold tracking-tight text-[var(--text)] tabular-nums">{scheduledTestsCount}</div><div className="mt-1 text-[10px] sm:text-xs font-medium text-[var(--muted)]">Upcoming</div></div>
              </div>
            </div>
          </div>
        </section>
        <WeeklyArenaCalendar tests={tests} now={nowMs} unavailable={loading || !!loadError} />
        <section className="sticky top-[calc(var(--nav-h,64px)+8px)] z-20 max-w-6xl mx-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-xl p-3 sm:p-4">
          <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
            <div className="relative flex-1 min-w-0">
              <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
              <input type="search" aria-label="Search tests or examiners" placeholder="Search tests, subjects or examiners" value={search} onChange={(e) => setSearch(e.target.value)} className="w-full min-h-11 pl-10 pr-4 rounded-xl bg-[var(--input-bg)] border border-[var(--input-border)] text-base sm:text-sm text-[var(--text)] placeholder-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent/50" />
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none -mx-1 px-1 pb-0.5">
              {['all', 'mathematics', 'physics', 'chemistry', 'biology', 'english'].map((subj) => (
                <button key={subj} type="button" aria-pressed={subjectFilter === subj} onClick={() => setSubjectFilter(subj)} className={`min-h-11 px-3.5 rounded-xl text-xs font-semibold capitalize whitespace-nowrap transition-all shrink-0 ${subjectFilter === subj ? 'bg-[var(--surface)] text-accent-text border border-accent' : 'bg-[var(--surface-raised)] text-[var(--muted)] hover:text-[var(--text)] border border-[var(--border)]'}`}>
                  {subj === 'all' ? 'All subjects' : subj}
                </button>
              ))}
            </div>
          </div>
        </section>
        {/* ── Test List (Dedicated Captain Tests Section) ── */}
        <div className="max-w-6xl mx-auto mt-8 space-y-4">
          {bannerError && (
            <div className="p-3.5 rounded-2xl bg-[var(--danger-bg)] border border-[var(--danger-border)] text-[var(--danger)] text-xs flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle size={15} className="shrink-0 text-[var(--danger)]" />
                <span>{bannerError}</span>
              </div>
              <button
                type="button"
                onClick={() => setBannerError(null)}
                className="text-[var(--danger)] hover:opacity-80 underline font-semibold shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {!loading && !loadError && !liveTestsCount && !scheduledTestsCount && (
            <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-[var(--text)]">
              <h2 className="font-bold">Between competitions</h2>
              <p className="mt-1 mb-3 text-sm">No upcoming test is listed. Practise now or join our WhatsApp community for announcements.</p>
              <div className="flex flex-wrap gap-4 text-sm font-semibold underline">
                <Link to="/mcqs">Practise by exam</Link>
                <a href="https://chat.whatsapp.com/L3EYfjDXFNOGTzZjAjRuvg" target="_blank" rel="noopener noreferrer">Join WhatsApp</a>
                <Link to="/examiners">Host for your class</Link>
              </div>
            </section>
          )}
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--text)]">Explore tests</h2>
              <p className="mt-1 text-xs sm:text-sm text-[var(--muted)]">{filteredTests.length} {filteredTests.length === 1 ? 'test' : 'tests'} found · One verified attempt per drill</p>
            </div>
          </div>

          {featuredTest && (
            <Link className="arena-banner" to={routes.grandLineTest(featuredTest.id, featuredTest.title)}>
              <div>
                <small>{computeGrandLineTestStatus(featuredTest, nowMs) === 'live' ? 'Live now' : 'Upcoming'} · {featuredTest.subject}</small>
                <h3>{featuredTest.title}</h3>
              </div>
              <span><Clock size={17} aria-hidden="true" />{getGrandLineCountdownLabel(featuredTest, nowMs) || 'View test details'}</span>
            </Link>
          )}
          {loading ? (
            <div className="space-y-3">
              <Skeleton height={80} />
              <Skeleton height={80} />
              <Skeleton height={80} />
            </div>
          ) : loadError ? (
            <div className="p-10 text-center rounded-[28px] glass-panel space-y-3">
              <AlertCircle size={32} className="mx-auto text-danger" />
              <p className="text-sm font-bold text-[var(--text)]">{loadError}</p>
              <p className="text-xs text-[var(--muted)]">
                Please check your connection and try again.
              </p>
              <div className="pt-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setRetryCount((c) => c + 1)}
                >
                  <span>Retry</span>
                </Button>
              </div>
            </div>
          ) : filteredTests.length === 0 ? (
            <div className="p-12 text-center rounded-[28px] glass-panel text-[var(--muted)] text-sm space-y-2">
              <Compass size={32} className="mx-auto text-[var(--text-faint)]" />
              <p>No tests match your filter right now.</p>
              <p className="text-xs text-[var(--text-faint)]">
                Check back soon or apply as an ambassador to author your own mock!
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4 items-stretch">
              {filteredTests.slice(0,displayCount).map((test) => {
                const myAttempt = myAttemptsMap[test.id];
                const isAttempted = Boolean(myAttempt);
                const effectiveStatus = computeGrandLineTestStatus(test, nowMs);
                const countdownLabel = getGrandLineCountdownLabel(test, nowMs);

                return (
                  <article
                    key={test.id}
                    data-arena-status={effectiveStatus}
                    className="group relative overflow-hidden rounded-[22px] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 flex flex-col justify-between gap-4 w-full min-w-0 h-full motion-safe:hover:-translate-y-0.5 hover:border-accent/50 motion-safe:transition-all duration-200"
                  >
                    <div className="flex flex-col gap-2.5 min-w-0 w-full">
                      {/* Row 1: Badges */}
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-heading uppercase px-2 py-0.5 rounded-full bg-[var(--surface-raised)] border border-[var(--border)] text-accent-text max-w-full [overflow-wrap:anywhere]">
                          {test.subject}
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--muted)] whitespace-nowrap">
                          {`${test.questionCount} ${test.questionCount === 1 ? 'Question' : 'Questions'}`}
                        </span>

                        {/* Status Pill & Countdown */}
                        <GrandLineStatusPills
                          test={test}
                          nowMs={nowMs}
                          showWindow={isAdmin}
                          showCountdown={true}
                        />

                        {isAttempted && myAttempt && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-[var(--success-bg)] border border-[var(--success-border)] text-[var(--success)] whitespace-nowrap">
                            <CheckCircle2 size={11} className="shrink-0" />
                            <span>
                              {`Attempted · ${arenaScoreText(test.title, test.subject, myAttempt.score, myAttempt.totalQuestions)} (${computeScorePercentage(myAttempt.score, myAttempt.totalQuestions, myAttempt.percentage)}%)`}
                            </span>
                          </span>
                        )}
                      </div>

                      {/* Row 2: Full-width Title */}
                      <Link
                        to={routes.grandLineTest(test.id, test.title)}
                        title={test.title}
                        className="block w-full min-w-0 text-[17px] sm:text-lg font-extrabold leading-snug tracking-[-0.02em] text-[var(--text)] group-hover:text-accent-text transition-colors break-words line-clamp-3 sm:min-h-[3.6em]"
                      >
                        {test.title}
                      </Link>

                      {/* Row 3: Schedule & Author Metadata */}
                      {effectiveStatus === 'scheduled' && test.startAt && (
                        <p className="text-xs text-[var(--warning)] flex items-center gap-1.5 flex-wrap">
                          <Calendar size={12} className="shrink-0" />
                          <span>
                            Starts on <strong>{formatPktDateTime(test.startAt)}</strong>
                            {countdownLabel ? ` (${countdownLabel})` : ''}
                          </span>
                        </p>
                      )}
                      {effectiveStatus === 'ended' && test.endAt && (
                        <p className="text-xs text-[var(--muted)] flex items-center gap-1.5 flex-wrap">
                          <Clock size={12} className="shrink-0" />
                          <span>Ended on {formatPktDateTime(test.endAt)}</span>
                        </p>
                      )}

                      <p className="text-xs text-[var(--muted)] flex items-center gap-2 min-w-0 truncate">
                        <span className="truncate">
                          Authored by:{' '}
                          <strong className="text-[var(--text)]">
                            {test.creatorName || test.captainName}
                          </strong>{' '}
                          (#{test.creatorShortId || 'CAPT'})
                        </span>
                      </p>
                    </div>

                    {/* Row 4: Action Buttons */}
                    <div className="w-full min-w-0 pt-3 border-t border-[var(--border)] flex items-center gap-2 flex-wrap">
                      {isAdmin && (
                        <GrandLineAdminRowControls
                          test={test}
                          nowMs={nowMs}
                          compact={true}
                          onUpdated={(updated) => {
                            setTests((prev) =>
                              prev.map((item) =>
                                item.id === updated.id ? { ...item, ...updated } : item
                              )
                            );
                          }}
                        />
                      )}

                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setActiveLeaderboardTestId(test.id)}
                        className={
                          activeLeaderboardTestId === test.id
                            ? 'border-accent text-accent-text'
                            : ''
                        }
                      >
                        <Trophy size={13} />
                        <span>Leaderboard</span>
                      </Button>

                      {isAttempted ? (
                        <>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => navigate(routes.grandLineTestRun(test.id, 'result'))}
                          >
                            <Eye size={13} />
                            <span>View Result</span>
                          </Button>

                          <PdfDownloadButton
                            variant="outline"
                            label={isAdmin ? 'Download Report' : 'Download PDF'}
                            className="text-xs py-1 px-2.5 h-8 font-semibold"
                            onDownload={async (onProgress, signal) => {
                              const { downloadDrillResultPdfByTestId } = await import(
                                '@/utils/testPdfExporter'
                              );
                              await downloadDrillResultPdfByTestId(
                                test.id,
                                myAttempt,
                                profile?.displayName || user?.displayName || 'Student',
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
                              className="text-xs py-1 px-2.5 h-8 font-semibold border-[var(--success-border)] text-[var(--success)] hover:bg-[var(--success-bg)]"
                              onDownload={async (onProgress, signal) => {
                                const { downloadDrillResultPdfByTestId } = await import(
                                  '@/utils/testPdfExporter'
                                );
                                await downloadDrillResultPdfByTestId(
                                  test.id,
                                  myAttempt,
                                  profile?.displayName || user?.displayName || 'Administrator',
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
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => handleStartTestClick(test)}
                            >
                              <Play size={13} />
                              <span>Take Test</span>
                            </Button>
                          )}

                          {effectiveStatus === 'scheduled' && (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-[var(--warning-bg)] text-[var(--warning)] border border-[var(--warning-border)] tabular-nums">
                              <Clock size={12} />
                              <span>
                                {countdownLabel ||
                                  (test.startAt
                                    ? `Starts ${formatPktDateTime(test.startAt)}`
                                    : 'Scheduled')}
                              </span>
                            </span>
                          )}

                          {effectiveStatus === 'ended' && (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-[var(--surface-raised)] text-[var(--text-muted)] border border-[var(--border)]">
                              <span>Ended</span>
                            </span>
                          )}

                          {isAdmin && (
                            <PdfDownloadButton
                              variant="outline"
                              label="Download PDF (Key)"
                              className="text-xs py-1 px-2.5 h-8 font-semibold border-[var(--success-border)] text-[var(--success)] hover:bg-[var(--success-bg)]"
                              onDownload={async (onProgress, signal) => {
                                const { downloadDrillResultPdfByTestId } = await import(
                                  '@/utils/testPdfExporter'
                                );
                                await downloadDrillResultPdfByTestId(
                                  test.id,
                                  undefined,
                                  profile?.displayName || user?.displayName || 'Administrator',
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
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {filteredTests.length>displayCount && <button type="button" className="block mx-auto my-4 font-bold underline" onClick={()=>setDisplayCount(n=>n+28)}>Show more tests ({filteredTests.length-displayCount} remaining)</button>}
        <AdSlot slotId="grandline_mid" wrapperClassName="max-w-6xl mx-auto my-8 sm:my-10" />

        {/* ── Test Leaderboard Section ── */}
        <div className="max-w-6xl mx-auto mt-10 pt-8 border-t border-[var(--border)] space-y-5">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Trophy size={20} className="text-accent-text shrink-0" />
                <h2
                  className="text-lg sm:text-xl font-bold text-[var(--text)] font-heading truncate"
                  style={{ fontFamily: 'var(--font-heading)', letterSpacing: '0.01em' }}
                >
                  {activeTest ? `Leaderboard: ${activeTest.title}` : 'Test Leaderboard'}
                </h2>
              </div>
              <p className="text-xs text-[var(--muted)] mt-1">
                Ranked by highest score first. Ties broken by shorter completion time. Emails are kept strictly private.
              </p>
            </div>

            {activeTest && !loadingLeaderboard && !leaderboardError && (
              <span className="glass-pill px-3 py-1 text-xs font-mono text-[var(--muted)] shrink-0">
                {`${leaderboard.length} ${leaderboard.length === 1 ? 'Attempt' : 'Attempts'} Recorded`}
              </span>
            )}
          </div>

          {loadingLeaderboard ? (
            <div className="space-y-2.5" aria-label="Loading leaderboard" aria-live="polite">
              <Skeleton height={56} />
              <Skeleton height={56} />
              <Skeleton height={56} />
            </div>
          ) : leaderboardError ? (
            <div className="p-8 text-center rounded-2xl glass-panel space-y-3" role="alert">
              <AlertCircle size={24} className="mx-auto text-danger" />
              <p className="text-xs text-[var(--muted)]">{leaderboardError}</p>
              <Button variant="outline" size="sm" onClick={() => setLeaderboardRetryCount((count) => count + 1)}>
                <span>Retry leaderboard</span>
              </Button>
            </div>
          ) : leaderboard.length === 0 ? (
            <div className="p-8 text-center rounded-2xl glass-panel text-xs text-[var(--muted)]">
              No attempts submitted yet for this test. Be the first to claim rank #1!
            </div>
          ) : (
            <div className="glass-panel p-3 sm:p-6 rounded-[28px] space-y-2 overflow-hidden">
              <ArenaPodium entries={leaderboard.map((entry, idx) => ({
                rank: entry.rank ?? idx + 1,
                name: String(entry.userName || entry.studentName || entry.name || 'Student').trim() || 'Student',
                result: `${computeScorePercentage(entry.score, entry.totalQuestions, entry.percentage)}%`,
              }))} />
              {leaderboard.map((entry, idx) => {
                const rank = entry.rank ?? idx + 1;
                const studentName =
                  String(
                    entry.userName || entry.studentName || entry.name || 'Student'
                  ).trim() || 'Student';
                const accuracyPct = computeScorePercentage(
                  entry.score,
                  entry.totalQuestions,
                  entry.percentage
                );
                const isOwnRow = Boolean(
                  user &&
                    ((entry.userUid && entry.userUid === user.uid) ||
                      (entry.studentUid && entry.studentUid === user.uid))
                );

                return (
                  <div
                    key={entry.id || `${rank}-${studentName}-${idx}`}
                    className={`p-3 sm:p-3.5 rounded-2xl glass-row flex items-center justify-between gap-2.5 sm:gap-3 text-xs min-w-0 ${
                      isOwnRow
                        ? 'border border-accent/50 bg-accent/10'
                        : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                      <div
                        className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center font-bold text-[11px] sm:text-xs shrink-0 font-heading tabular-nums ${
                          rank === 1
                            ? 'bg-amber-400 text-black'
                            : rank === 2
                            ? 'bg-slate-300 text-black'
                            : rank === 3
                            ? 'bg-amber-600 text-white'
                            : 'bg-[var(--surface-raised)] text-[var(--text-muted)] border border-[var(--border)]'
                        }`}
                      >
                        {rank}
                      </div>

                      <BoardlyAvatar
                        uid={entry.userUid || entry.studentUid || entry.id || `${rank}-${studentName}`}
                        size={32}
                        name={studentName}
                        equippedAvatar={entry.userAvatar || undefined}
                        forceStatic
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="font-bold text-xs sm:text-sm text-[var(--text)] truncate"
                            title={studentName}
                          >
                            {studentName}
                          </span>
                          {isOwnRow && (
                            <span className="px-1.5 py-0.2 rounded-full bg-accent text-white text-[9px] font-heading font-bold uppercase shrink-0">
                              You
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] font-mono text-[var(--text-faint)] block truncate tabular-nums">
                          {formatTimeTaken(entry.timeTakenSeconds)}
                          {entry.date ? ` · ${entry.date}` : ''}
                        </span>
                      </div>
                    </div>

                    <div className="text-right shrink-0 tabular-nums">
                      <span className="text-xs sm:text-sm font-bold font-heading text-accent-text block">
                        {arenaScoreText(entry.testTitle, entry.subject, entry.score, entry.totalQuestions)}
                      </span>
                      <span className="text-[10px] font-mono text-[var(--text-faint)] block">
                        {accuracyPct}% accuracy
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export default GrandLinePage;

