import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Trophy, ArrowRight, Sparkles, AlertTriangle, RefreshCw } from 'lucide-react';
import { PageMeta } from '@/components/ui/PageMeta';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { BoardlyAvatar } from '@/components/ui/BoardlyAvatar';
import { UserTierBadge } from '@/components/ui/PlusBadge';
import { RoleBadge } from '@/components/ui/RoleBadge';
import {
  computeScorePercentage,
  getGlobalGrandLineTopScorers,
  getAllPublicGrandLineTests,
  type AmbassadorTestDoc,
  type GlobalTopScorerEntry,
} from '@/services/ambassadorTestService';
import {
  getPublicProfiles,
  getCachedPublicProfile,
  subscribePublicProfile,
  type PublicUserProfileSummary,
} from '@/services/publicProfileService';
import { isAdminAccount } from '@/constants/superAdmin';
import { useAuth } from '@/contexts/AuthContext';
import { usePlusBadge } from '@/contexts/PlusBadgeContext';
import { useProBadge } from '@/contexts/ProBadgeContext';
import { buildEntitySlug } from '@/utils/privacy';
import { getDisplayName } from '@/utils/displayName';
import { readSwrCache, writeSwrCache } from '@/lib/swrCache';

const LEADERBOARD_SWR_KEY = 'gl_leaderboard_enriched_v2';

interface CachedLeaderboardSnapshot {
  scorers: GlobalTopScorerEntry[];
  profilesByUid: Record<string, PublicUserProfileSummary>;
  tests: AmbassadorTestDoc[];
}

function formatTimeTaken(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function getRankBadgeClass(rank: number): string {
  if (rank === 1) return 'rank-badge rank-badge--1';
  if (rank === 2) return 'rank-badge rank-badge--2';
  if (rank === 3) return 'rank-badge rank-badge--3';
  return 'rank-badge rank-badge--default';
}

export const GrandLineLeaderboardPage: React.FC = () => {
  const { user } = useAuth();
  const { effectivePlusBadgeId: ownPlusBadgeId } = usePlusBadge();
  const { effectiveProBadge: ownProBadge } = useProBadge();
  const initialCache = readSwrCache<CachedLeaderboardSnapshot>(LEADERBOARD_SWR_KEY)?.data || null;

  const [scorers, setScorers] = useState<GlobalTopScorerEntry[]>(
    () => initialCache?.scorers || []
  );
  const [tests, setTests] = useState<AmbassadorTestDoc[]>(
    () => initialCache?.tests || []
  );
  const [profilesByUid, setProfilesByUid] = useState<Record<string, PublicUserProfileSummary>>(
    () => initialCache?.profilesByUid || {}
  );
  const [loading, setLoading] = useState<boolean>(() => !initialCache);
  const [loadError, setLoadError] = useState(false);

  const loadLeaderboardData = useCallback(async (background = false) => {
    if (!background) {
      setLoading(true);
    }
    setLoadError(false);
    try {
      // Kick off tests fetch in parallel without blocking the leaderboard rows
      const publicTestsPromise = getAllPublicGrandLineTests().catch(
        () => [] as AmbassadorTestDoc[]
      );

      // 1. Fetch top scorers and all their public profiles (avatars + PRO status) in a single batched flow
      // before rendering the rows so name, avatar, PRO badge, and score appear together at once.
      const topList = await getGlobalGrandLineTopScorers(25);
      const uids = Array.from(
        new Set(
          topList
            .map((e) => (e.studentUid || '').trim())
            .filter((uid) => uid.length > 0)
        )
      );

      const mergedProfiles: Record<string, PublicUserProfileSummary> = {};
      for (const uid of uids) {
        const cached = getCachedPublicProfile(uid);
        if (cached) mergedProfiles[uid] = cached;
      }

      if (uids.length > 0) {
        try {
          const fetched = await getPublicProfiles(uids);
          fetched.forEach((prof, uid) => {
            mergedProfiles[uid] = prof;
          });
        } catch {
          // Keep cached profiles on transient network error
        }
      }

      setProfilesByUid(mergedProfiles);
      setScorers(topList);
      setLoading(false);

      const publicTests = await publicTestsPromise;
      const slicedTests = publicTests.slice(0, 6);
      setTests(slicedTests);

      writeSwrCache<CachedLeaderboardSnapshot>(
        LEADERBOARD_SWR_KEY,
        {
          scorers: topList,
          profilesByUid: mergedProfiles,
          tests: slicedTests,
        },
        true
      );
    } catch {
      if (!background) {
        setLoadError(true);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const cached = readSwrCache<CachedLeaderboardSnapshot>(LEADERBOARD_SWR_KEY)?.data;
    if (cached) {
      setScorers(cached.scorers);
      setProfilesByUid(cached.profilesByUid);
      setTests(cached.tests);
      setLoading(false);
      void loadLeaderboardData(true);
    } else {
      void loadLeaderboardData(false);
    }
  }, [loadLeaderboardData]);

  // Live-sync profile & badge changes saved in Settings without requiring a hard refresh
  const trackedUidKey = scorers
    .map((e) => (e.studentUid || '').trim())
    .filter(Boolean)
    .sort()
    .join(',');

  useEffect(() => {
    if (!trackedUidKey) return;
    const uids = Array.from(new Set(trackedUidKey.split(',').filter(Boolean)));
    const unsubs = uids.map((uid) =>
      subscribePublicProfile(uid, (updated) => {
        setProfilesByUid((prev) => ({ ...prev, [uid]: updated }));
      })
    );
    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [trackedUidKey]);

  return (
    <div data-student-page="arena" className="min-h-full bg-[var(--bg)] text-[var(--text)] pt-2 sm:pt-3 pb-12 px-3 sm:px-6 overflow-x-clip">
      <PageMeta
        title="Grand Line Leaderboard — Live Standings & Top Scorers | Boardly"
        description="View real-time student rankings and top scorers across public Grand Line mock tests authored by Nakama Captains on Boardly."
        canonicalPath="/grand-line/leaderboard"
      />

      <div className="max-w-5xl mx-auto">
        <Breadcrumbs
          items={[
            { label: 'Grand Line', href: '/grand-line' },
            { label: 'Leaderboard' },
          ]}
        />

        <section className="captain-glass-panel p-5 sm:p-8 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="section-chip-red mb-3">
              <Sparkles size={13} />
              <span>LIVE STANDINGS</span>
            </div>
            <h1 className="font-dot text-2xl sm:text-4xl font-bold text-[var(--text)] mb-2">
              Grand Line Top Scorers
            </h1>
            <p className="text-sm text-[var(--muted)]">
              Real-time rankings from public Grand Line test attempts across Pakistan.
            </p>
          </div>
          <Link
            to="/grand-line"
            className="btn-primary min-h-[44px] px-5 py-2.5 text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0 self-start sm:self-auto"
          >
            <span>Browse Public Tests</span>
            <ArrowRight size={14} />
          </Link>
        </section>

        <section className="captain-glass-panel p-3 sm:p-6 mb-6 overflow-hidden">
          <div className="flex items-center justify-between gap-2 mb-4 px-1 sm:px-0">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
              GLOBAL TOP PERFORMERS
            </h2>
            {!loading && !loadError && scorers.length > 0 && (
              <span className="text-xs font-mono text-[var(--muted)] tabular-nums">
                {`${scorers.length} ${scorers.length === 1 ? 'student' : 'students'}`}
              </span>
            )}
          </div>

          {loading ? (
            <div className="space-y-2.5" data-testid="leaderboard-skeleton-rows">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div
                  key={i}
                  className="ranking-glass-row min-h-[64px] flex items-center justify-between gap-2.5 p-2.5 sm:px-4 sm:py-3.5 animate-pulse"
                >
                  <div className="flex items-center gap-2 sm:gap-3.5 min-w-0 flex-1">
                    <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-[var(--border)] shrink-0" />
                    <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-full bg-[var(--border)] shrink-0" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="h-3.5 w-32 sm:w-44 rounded bg-[var(--border)]" />
                      <div className="h-2.5 w-24 sm:w-36 rounded bg-[var(--border)]/60" />
                    </div>
                  </div>
                  <div className="shrink-0 space-y-1.5 text-right">
                    <div className="h-3.5 w-10 rounded bg-[var(--border)] ml-auto" />
                    <div className="h-2.5 w-8 rounded bg-[var(--border)]/60 ml-auto" />
                  </div>
                </div>
              ))}
            </div>
          ) : loadError ? (
            <div className="captain-glass-card p-8 text-center">
              <AlertTriangle size={26} className="text-[#D71921] mx-auto mb-2" />
              <p className="text-sm font-bold text-[var(--text)] mb-1">
                Could not load leaderboard standings
              </p>
              <p className="text-xs text-[var(--muted)] mb-4">
                Please check your connection and try again.
              </p>
              <button
                type="button"
                onClick={() => void loadLeaderboardData(false)}
                className="btn-primary min-h-[44px] px-5 py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RefreshCw size={13} />
                <span>Retry</span>
              </button>
            </div>
          ) : scorers.length === 0 ? (
            <div className="captain-glass-card p-8 text-center">
              <Trophy size={26} className="text-[var(--muted)] mx-auto mb-2" />
              <p className="text-sm font-bold text-[var(--text)] mb-1">
                No attempts yet. Be the first.
              </p>
              <p className="text-xs text-[var(--muted)] mb-4">
                Nakama Captains publish tests on Grand Line anytime.
              </p>
              <Link
                to="/grand-line"
                className="btn-primary min-h-[44px] px-5 py-2 text-xs font-semibold inline-flex items-center justify-center"
              >
                Explore Grand Line Tests
              </Link>
            </div>
          ) : (
            <div className="space-y-2.5">
              {scorers.map((entry, idx) => {
                const rank = entry.rank || idx + 1;
                const uid = (entry.studentUid || '').trim();
                const liveProfile = uid ? profilesByUid[uid] : undefined;
                const displayName = getDisplayName(
                  {
                    display_name: liveProfile?.displayName,
                    studentName: entry.studentName,
                    name: entry.name,
                    username: liveProfile?.username,
                    userName: entry.userName,
                  },
                  'Student'
                );
                const isCurrentUser = Boolean(user?.uid && uid && uid === user.uid);
                const isSuperAdminActor =
                  Boolean(liveProfile?.isSuperAdmin) ||
                  liveProfile?.role === 'superadmin' ||
                  liveProfile?.role === 'admin' ||
                  isAdminAccount(uid);
                const plusBadgeId = isCurrentUser
                  ? ownPlusBadgeId
                  : typeof liveProfile?.plusBadge === 'number'
                  ? liveProfile.plusBadge
                  : typeof (entry as any).plusBadge === 'number'
                  ? (entry as any).plusBadge
                  : null;
                const proBadgeDesign = isCurrentUser
                  ? ownPlusBadgeId === null
                    ? ownProBadge
                    : null
                  : liveProfile?.proBadge || (entry as any).proBadge || null;
                const displayPercentage = computeScorePercentage(
                  entry.score,
                  entry.totalQuestions,
                  entry.percentage
                );

                return (
                  <div
                    key={`${uid || displayName}-${idx}`}
                    className={`ranking-glass-row min-h-[64px] sm:min-h-[68px] flex items-center justify-between gap-2 sm:gap-3 px-2.5 py-2.5 sm:px-4 sm:py-3.5 ${
                      isCurrentUser ? 'ranking-glass-row--highlight' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2 sm:gap-3.5 min-w-0 flex-1">
                      <span
                        className={`${getRankBadgeClass(rank)} !w-6 !h-6 !text-[10px] sm:!w-8 sm:!h-8 sm:!text-xs shrink-0`}
                      >
                        #{rank}
                      </span>
                      <div className="w-9 h-9 sm:w-[44px] sm:h-[44px] shrink-0 flex items-center justify-center">
                        <BoardlyAvatar
                          uid={uid || `${rank}-${displayName}`}
                          name={displayName}
                          equippedAvatar={
                            liveProfile?.equippedAvatar ||
                            liveProfile?.equippedAvatarId ||
                            liveProfile?.avatar ||
                            entry.userAvatar ||
                            null
                          }
                          equippedFrameId={liveProfile?.equippedFrameId || null}
                          isSuperAdmin={isSuperAdminActor}
                          size={38}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1 sm:gap-1.5 min-w-0">
                          <span className="text-[13px] sm:text-sm font-bold text-[var(--text)] truncate min-w-0">
                            {displayName}
                          </span>
                          {(typeof plusBadgeId === 'number' || Boolean(proBadgeDesign)) && (
                            <span className="shrink-0 scale-90 sm:scale-100 origin-left inline-flex items-center">
                              <UserTierBadge
                                plusBadgeId={plusBadgeId}
                                proBadgeDesign={proBadgeDesign}
                                size="sm"
                                listMode
                              />
                            </span>
                          )}
                          <RoleBadge
                            role={liveProfile?.role}
                            customRole={liveProfile?.customRole}
                            isSuperAdmin={isSuperAdminActor}
                            size="sm"
                          />
                          {isCurrentUser && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#D71921] text-white shrink-0">
                              You
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[var(--muted)] font-mono tabular-nums truncate mt-0.5">
                          {`${entry.testTitle ? `${entry.testTitle} · ` : ''}${formatTimeTaken(entry.timeTakenSeconds)} · ${displayPercentage}%`}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0 whitespace-nowrap tabular-nums pl-1 sm:pl-2">
                      <span className="text-xs sm:text-sm font-bold font-mono text-[var(--text)] block whitespace-nowrap">
                        {entry.totalQuestions > 0
                          ? `${entry.score}/${entry.totalQuestions}`
                          : `${entry.score}`}
                      </span>
                      <span className="text-[11px] font-bold text-[#D71921] block whitespace-nowrap mt-0.5">
                        {`${displayPercentage}%`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {tests.length > 0 && (
          <section className="captain-glass-panel p-5 sm:p-6">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)] mb-4">
              ACTIVE GRAND LINE TESTS
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-stretch">
              {tests.map((t) => {
                const qCount = t.questionCount || t.questions?.length || 0;
                return (
                  <Link
                    key={t.id}
                    to={`/grand-line/test/${buildEntitySlug(t.id, t.title)}`}
                    className="captain-glass-card captain-glass-card--interactive p-4 sm:p-5 h-full min-h-[112px] flex flex-col justify-between gap-2"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <span className="inline-block text-[10px] font-mono font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md bg-[#D71921]/12 text-[#D71921]">
                        {t.subject}
                      </span>
                      <h3 className="font-sans text-sm sm:text-base font-bold text-[var(--text)] leading-snug line-clamp-2">
                        {t.title}
                      </h3>
                    </div>
                    <p className="text-xs text-[var(--muted)] tabular-nums truncate pt-1">
                      {`${qCount} ${qCount === 1 ? 'question' : 'questions'} · By ${getDisplayName({ displayName: t.creatorName }, 'Captain')}`}
                    </p>
                  </Link>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};

export default GrandLineLeaderboardPage;
