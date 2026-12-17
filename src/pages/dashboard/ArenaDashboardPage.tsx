import { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { collection, query, orderBy, limit, getDocs } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/contexts/AuthContext';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { LineLoader } from '@/components/ui/LineLoader';
import { EmptyState } from '@/components/ui/EmptyState';
import { BoardlyAvatar } from '@/components/ui/BoardlyAvatar';
import { UserBadges } from '@/components/ui/UserBadges';
import { Award, Compass, ArrowRight, AlertCircle, RefreshCw } from 'lucide-react';
import { useProfileModal } from '@/contexts/ProfileModalContext';
import { AdSlot } from '@/components/AdSlot';

interface LeaderboardItem {
  id: string;
  uid: string;
  displayName: string;
  university?: string;
  city?: string;
  score: number;
  streak?: number;
  photoURL?: string | null;
  role?: string;
  planTier?: string;
  plusBadge?: number | null;
  proBadge?: string | null;
}

export function ArenaDashboardPage() {
  const { user, profile } = useAuth();
  const { openProfile } = useProfileModal();
  const location = useLocation();
  const tabParam = new URLSearchParams(location.search).get('tab');
  const activeTab = tabParam === 'mock-exams' ? 'mock-exams' : 'leaderboard';
  function tabLink(tab: typeof activeTab) {
    const search = new URLSearchParams(location.search);
    search.set('tab', tab);
    return { pathname: location.pathname, search: search.toString(), hash: location.hash };
  }

  const [leaderboard, setLeaderboard] = useState<LeaderboardItem[]>([]);
  const [loadingLeaderboard, setLoadingLeaderboard] = useState(true);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);
  const [leaderboardRetryKey, setLeaderboardRetryKey] = useState(0);

  useEffect(() => {
    let isMounted = true;
    async function fetchLeaderboardData() {
      setLoadingLeaderboard(true);
      setLeaderboardError(null);
      try {
        let primaryErr: any = null;
        let snap = await getDocs(
          query(collection(db, 'publicProfiles'), orderBy('publicStats.score', 'desc'), limit(15))
        ).catch((e) => {
          primaryErr = e;
          return null;
        });
        if (!snap || snap.empty) {
          const secondarySnap = await getDocs(
            query(collection(db, 'leaderboard'), orderBy('score', 'desc'), limit(15))
          ).catch((e) => {
            if (!primaryErr) primaryErr = e;
            return null;
          });
          if (secondarySnap) snap = secondarySnap;
        }
        if (!isMounted) return;

        if (!snap && primaryErr) {
          setLeaderboard([]);
          setLeaderboardError(
            primaryErr?.code === 'resource-exhausted'
              ? 'Leaderboard is temporarily busy due to high traffic. Please retry.'
              : 'Could not load national leaderboard rankings. Please retry.'
          );
          return;
        }

        if (snap && !snap.empty) {
          const items: LeaderboardItem[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              uid: d.id,
              displayName: data.displayName || data.name || 'Anonymous Student',
              university: data.targetUniversity || 'Top Tier University',
              city: data.city || 'Pakistan',
              score:
                typeof data.publicStats?.score === 'number'
                  ? data.publicStats.score
                  : typeof data.score === 'number'
                  ? data.score
                  : 0,
              streak:
                typeof data.publicStats?.streak === 'number'
                  ? data.publicStats.streak
                  : typeof data.streak === 'number'
                  ? data.streak
                  : 0,
              photoURL: data.avatarUrl || data.photoURL || null,
              role: data.role,
              planTier: data.planTier || data.plan,
              plusBadge: typeof data.plusBadge === 'number' ? data.plusBadge : null,
              proBadge: typeof data.proBadge === 'string' ? data.proBadge : null,
            };
          });
          setLeaderboard(items);
        } else {
          setLeaderboard([]);
        }
      } catch (err: any) {
        console.warn('[ArenaDashboardPage] Failed to load leaderboard:', err);
        if (isMounted) {
          setLeaderboard([]);
          setLeaderboardError('Could not load national leaderboard rankings. Please retry.');
        }
      } finally {
        if (isMounted) setLoadingLeaderboard(false);
      }
    }
    fetchLeaderboardData();
    return () => {
      isMounted = false;
    };
  }, [user, profile, leaderboardRetryKey]);

  return (
    <div data-student-page="arena" className="w-full flex flex-col gap-6">
      {/* ── Segmented Control: "Leaderboard | Grand Line" ─────────────── */}
      <div className="w-full max-w-[320px] mx-auto h-11 p-1 rounded-full bg-[var(--surface-2)] border border-[var(--border)] grid grid-cols-2 gap-1 items-center">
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
        <Card className="p-6">
          <div className="flex items-center justify-between pb-4 border-b border-[var(--border)]">
            <div>
              <span className="badge-pill mb-1">Verified National Rankings</span>
              <h2
                className="text-xl font-bold text-[var(--text)] tracking-tight"
                style={{ fontFamily: 'var(--font-heading)' }}
              >
                National Entrance Leaderboard
              </h2>
            </div>
            <span className="text-xs text-[var(--text-muted)] font-heading">Top Aspirants</span>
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
                <RefreshCw size={13} />
                Retry
              </button>
            </div>
          ) : leaderboard.length === 0 ? (
            <div className="py-6">
              <EmptyState
                icon={<Award size={36} className="text-[var(--text-muted)]" />}
                title="No leaderboard rankings yet"
                description="Complete practice sprints and national mock tests to appear on the nationwide honor roll."
              />
            </div>
          ) : (
            <div className="flex flex-col gap-2 mt-4">
              {leaderboard.map((item, index) => {
                const isCurrentUser = item.uid === user?.uid || item.displayName === 'You';
                const rankNum = String(index + 1).padStart(2, '0');

                return (
                  <div
                    key={item.id}
                    onClick={() => openProfile(item.uid)}
                    className={`p-3.5 sm:p-4 rounded-2xl flex items-center justify-between transition-colors cursor-pointer hover:border-[var(--red)] ${
                      isCurrentUser
                        ? 'bg-[var(--surface-2)] border-2 border-[var(--accent)] shadow-sm'
                        : 'bg-[var(--surface)] border border-[var(--border)]'
                    }`}
                    title={isCurrentUser ? 'View your profile' : `View ${item.displayName}'s profile`}
                  >
                    <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                      <span className="font-heading font-bold text-base sm:text-lg text-[var(--text-muted)] w-7 shrink-0 text-left">
                        {rankNum}
                      </span>

                      <div className="shrink-0">
                        <BoardlyAvatar
                          uid={item.uid}
                          name={item.displayName}
                          photoURL={item.photoURL || null}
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
                          <UserBadges
                            uid={item.uid}
                            user={item as any}
                            size={14}
                          />
                          {isCurrentUser && (
                            <span className="badge-pill-red text-[10px] px-2 py-0.5 shrink-0">
                              You
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
                          {item.university || 'Engineering Track'} {item.city ? `· ${item.city}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-heading font-bold text-sm sm:text-base text-[var(--text)]">
                        {item.score} pts
                      </div>
                      <div className="font-heading text-[10px] text-[var(--text-muted)]">
                        {item.streak ? `${item.streak}d streak` : 'active'}
                      </div>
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
                  Available Any Time
                </h3>
                <p className="text-xs text-[var(--muted)] mt-1">
                  Tests published by verified Boardly Examiners from leading universities across Pakistan.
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
