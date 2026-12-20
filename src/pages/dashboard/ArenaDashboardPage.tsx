import { ArenaPodium } from '@/components/arena/ArenaPodium';
import { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { getGrandLineLeaderboard, type GrandLineLeaderboardEntry } from '@/services/ambassadorTestService';
import { useAuth } from '@/contexts/AuthContext';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { LineLoader } from '@/components/ui/LineLoader';
import { EmptyState } from '@/components/ui/EmptyState';
import { UserBadges } from '@/components/ui/UserBadges';
import { BoardlyAvatar } from '@/components/ui/BoardlyAvatar';
import { Award, Compass, ArrowRight, AlertCircle } from 'lucide-react';
import { useProfileModal } from '@/contexts/ProfileModalContext';
import { AdSlot } from '@/components/AdSlot';

const accuracy = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });

export function ArenaDashboardPage() {
  const { user } = useAuth();
  const { openProfile } = useProfileModal();
  const location = useLocation();
  const tabParam = new URLSearchParams(location.search).get('tab');
  const activeTab = tabParam === 'mock-exams' ? 'mock-exams' : 'leaderboard';
  function tabLink(tab: typeof activeTab) {
    const search = new URLSearchParams(location.search);
    search.set('tab', tab);
    return { pathname: location.pathname, search: search.toString(), hash: location.hash };
  }

  const [leaderboard, setLeaderboard] = useState<GrandLineLeaderboardEntry[]>([]);
  const [loadingLeaderboard, setLoadingLeaderboard] = useState(true);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);
  const [leaderboardRetryKey, setLeaderboardRetryKey] = useState(0);

  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const rows = leaderboard.map((item, index) => ({ item, rank: item.rank ?? index + 1 }))
    .filter(({ item }) => !term || [item.displayName, item.lastTestTitle]
      .some(value => value?.toLowerCase().includes(term)));

  useEffect(() => {
    if (activeTab !== 'leaderboard') return;
    let mounted = true;
    setLoadingLeaderboard(true);
    setLeaderboardError(null);
    getGrandLineLeaderboard(15)
      .then((rows) => { if (mounted) setLeaderboard(rows); })
      .catch(() => {
        if (!mounted) return;
        setLeaderboard([]);
        setLeaderboardError('Could not load national leaderboard rankings. Please retry.');
      })
      .finally(() => { if (mounted) setLoadingLeaderboard(false); });
    return () => { mounted = false; };
  }, [activeTab, leaderboardRetryKey]);

  return (
    <div data-student-page="arena" className="w-full flex flex-col gap-6">
      <header className="arena-banner">
        <div><h1>Boardly Arena</h1><p>Timed mock exams and national rankings</p></div>
        <Link to="/grand-line">Find a test <ArrowRight size={16} /></Link>
      </header>
      {/* ── Segmented Control: "Leaderboard | Grand Line" ─────────────── */}
      <div className="arena-switch">
        <Link
          data-boardly-motion-choice aria-current={activeTab === 'leaderboard' ? 'page' : undefined}
          to={tabLink('leaderboard')}
          className={`h-full rounded-full text-xs sm:text-[13px] font-semibold transition-colors flex items-center justify-center cursor-pointer ${
            activeTab === 'leaderboard'
              ? 'bg-[var(--text)] text-[var(--bg)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text)]'
          }`}
          style={{ fontFamily: 'var(--font-heading)' }}
        >
          Leaderboard
        </Link>
        <Link
          data-boardly-motion-choice aria-current={activeTab === 'mock-exams' ? 'page' : undefined}
          to={tabLink('mock-exams')}
          className={`h-full rounded-full text-xs sm:text-[13px] font-semibold transition-colors flex items-center justify-center cursor-pointer ${
            activeTab === 'mock-exams'
              ? 'bg-[var(--text)] text-[var(--bg)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text)]'
          }`}
          style={{ fontFamily: 'var(--font-heading)' }}
        >
          Mock exams
        </Link>
      </div>

      {/* ── TAB 1: LEADERBOARD ─────────────────────────────────────────────── */}
      {activeTab === 'leaderboard' && (
        <Card className="p-3 sm:p-6">
          <div className="flex flex-wrap gap-2 items-center justify-between pb-4 border-b border-[var(--border)]">
            <div>
              <span className="badge-pill mb-1">Verified National Rankings</span>
              <h2
                className="text-xl font-bold text-[var(--text)] tracking-tight"
                style={{ fontFamily: 'var(--font-heading)' }}
              >
                National Entrance Leaderboard
              </h2>
            </div>
            <span className="text-xs text-[var(--text-muted)] font-heading">Accuracy · Correct answers</span>
          </div>

          {loadingLeaderboard ? (
            <LineLoader context="dashboard" variant="section" />
          ) : leaderboardError ? (
            <div className="mt-4 p-4 rounded-2xl border border-[var(--accent)]/40 bg-[var(--accent)]/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0 flex-1 text-xs sm:text-sm text-[var(--text)]">
                <AlertCircle size={18} className="text-[var(--accent)] shrink-0 mt-0.5" />
                <span>{leaderboardError}</span>
              </div>
              <button
                type="button"
                onClick={() => setLeaderboardRetryKey((k) => k + 1)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold bg-[var(--accent)] text-[var(--accent-contrast)] hover:opacity-90 cursor-pointer shrink-0"
              >
                Retry
              </button>
            </div>
          ) : leaderboard.length === 0 ? (
            <div className="py-6">
              <EmptyState
                icon={<Award size={36} className="text-[var(--text-muted)]" />}
                title="No leaderboard rankings yet"
                description="Complete a public Boardly Arena exam to appear on the nationwide honor roll."
              />
            </div>
          ) : (
            <div className="flex flex-col gap-2 mt-4">
              <ArenaPodium entries={leaderboard.map((item, index) => ({
                rank: item.rank ?? index + 1,
                name: item.displayName || 'Student',
                result: accuracy.format(item.bestPercentage / 100),
              }))} />
              <div className="relative mt-2">
                <input aria-label="Search leaderboard by student or exam" value={query}
                  onChange={event => setQuery(event.target.value)}
                  placeholder="Find a student or exam"
                  className="w-full min-h-12 rounded-xl border border-[var(--border)] bg-[var(--surface)] pl-3 pr-16 text-base text-[var(--text)] focus:border-[var(--accent)]" />
                {query && <button type="button" onClick={() => setQuery('')}
                  className="absolute inset-y-0 right-0 px-3 text-sm font-semibold text-[var(--accent-text)]">Clear</button>}
              </div>
              <p role="status" className="px-1 py-1 text-xs text-[var(--text-muted)]">
                {term ? rows.length ? `${rows.length} of ${leaderboard.length} students · National ranks shown`
                  : 'No matches in this list. Try another name or exam.' : `Top ${leaderboard.length} · National rankings`}
              </p>
              {rows.map(({ item, rank }) => {
                const isCurrentUser = item.uid === user?.uid;
                const rankNum = String(rank).padStart(2, '0');

                return (
                  <div
                    key={item.uid}
                    role="button"
                    tabIndex={0}
                    onKeyDown={event => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        openProfile(item.uid);
                      }
                    }}
                    onClick={() => openProfile(item.uid)}
                    className={`p-2.5 sm:p-4 rounded-2xl grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-2 items-center focus-visible:outline-[var(--accent)] transition-colors cursor-pointer hover:border-[var(--accent)] ${
                      isCurrentUser
                        ? 'bg-[var(--surface-2)] border-2 border-[var(--accent)]'
                        : 'bg-[var(--surface)] border border-[var(--border)]'
                    }`}
                    title={isCurrentUser ? 'View your profile' : `View ${item.displayName}'s profile`}
                  >
                    <div className="flex items-center gap-1.5 sm:gap-4 min-w-0">
                      <span className="font-heading font-bold text-base sm:text-lg text-[var(--text-muted)] w-6 shrink-0 text-left tabular-nums">
                        {rankNum}
                      </span>

                      <div className="shrink-0">
                        <BoardlyAvatar
                          uid={item.uid}
                          name={item.displayName}
                          photoURL={item.userAvatar || null}
                          size={40}
                        />
                      </div>

                      <div className="truncate min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="text-xs sm:text-sm font-bold text-[var(--text)] truncate"
                            style={{ fontFamily: 'var(--font-heading)' }}
                          >
                            {item.displayName}
                          </span>
                          <UserBadges uid={item.uid} size={14} />
                          {isCurrentUser && (
                            <span className="badge-pill-red text-[10px] px-2 py-0.5 shrink-0">
                              You
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
                          {item.lastTestTitle}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0 tabular-nums">
                      <div className="font-heading font-bold text-sm sm:text-base text-[var(--text)]">
                        {accuracy.format(item.bestPercentage / 100)}
                      </div>
                      <div className="font-heading text-[10px] text-[var(--text-muted)]">
                        {item.totalQuestions > 0 ? `${item.totalScore}/${item.totalQuestions} correct` : '—'}
                      </div>
                    </div>
                    <div aria-hidden="true" className="col-span-2 h-1 overflow-hidden rounded-full bg-[var(--surface-2)]">
                      <div className="h-full rounded-full bg-[var(--accent)] motion-safe:transition-[width] motion-safe:duration-300"
                        style={{ width: `${Math.min(100, Math.max(0, item.bestPercentage))}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {/* ── TAB 2: GRAND LINE ───────────────────────────────────────────────────── */}
      {activeTab === 'mock-exams' && (
        <Card variant="red" className="p-6 sm:p-8">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-4 max-w-lg">
              <Badge color="red-outline" dot>
                Mock exams
              </Badge>

              <h2
                className="text-2xl sm:text-3xl font-bold text-[var(--text)] tracking-tight leading-tight"
                style={{ fontFamily: 'var(--font-heading)', letterSpacing: '-0.02em' }}
              >
                Boardly Arena: Public Tests by Boardly Examiners
              </h2>

              <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed">
                Take tests created by verified Boardly Examiners from across Pakistan. Enter your name and Gmail, take the test, and see where you rank.
              </p>

              <div className="pt-2">
                <Link to="/grand-line" className="btn-red inline-flex items-center gap-2 px-6 py-3 text-xs font-bold">
                  <span>Browse Boardly Arena</span>
                  <ArrowRight size={14} />
                </Link>
              </div>
            </div>

            <div className="p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] flex flex-col items-center text-center gap-4 shrink-0 w-full md:w-80">
              <div className="w-12 h-12 rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--red)]">
                <Compass size={24} />
              </div>
              <div>
                <h3 className="font-heading font-bold text-sm text-[var(--text)]">
                  Test schedule
                </h3>
                <p className="text-xs text-[var(--muted)] mt-1">
                  Check opening and closing times before starting your mock exam.
                </p>
              </div>
              <Link to="/grand-line" className="btn-outline w-full text-center text-xs">
                Explore Available Tests
              </Link>
            </div>
          </div>
        </Card>
      )}

      <AdSlot slotId="grandline_mid" instanceKey="arena-dashboard" wrapperClassName="pt-1" />
    </div>
  );
}

export default ArenaDashboardPage;
