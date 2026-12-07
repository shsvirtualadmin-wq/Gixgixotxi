import { useEffect, useState } from 'react';
import { collection, query, orderBy, limit, getDocs } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { LineLoader } from '@/components/ui/LineLoader';
import { UserBadges } from '@/components/ui/UserBadges';
import { Trophy, Medal, ArrowLeft, Building2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageMeta } from '@/components/ui/PageMeta';

interface CaptainEntry {
  id: string;
  studentName?: string;
  institution?: string;
  city?: string;
  points?: number;
  activeUsersCount?: number;
  referralCount?: number;
  tier?: string;
  rank?: number;
}

export function CaptainLeaderboardPage() {
  const [captains, setCaptains] = useState<CaptainEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCampus, setSelectedCampus] = useState('All');

  useEffect(() => {
    async function fetchLeaderboard() {
      try {
        setLoading(true);
        const q = query(collection(db, 'captains'), orderBy('points', 'desc'), limit(30));
        const snap = await getDocs(q);

        if (!snap.empty) {
          const list = snap.docs.map((d, idx) => ({
            id: d.id,
            rank: idx + 1,
            ...d.data(),
          })) as CaptainEntry[];
          setCaptains(list);
        } else {
          setCaptains([]);
        }
      } catch (err) {
        console.warn('[CaptainLeaderboard] Fetch note:', err);
      } finally {
        setLoading(false);
      }
    }

    fetchLeaderboard();
  }, []);

  // Name masking helper: "First L."
  const maskName = (name?: string) => {
    if (!name) return 'Boardly Examiner';
    const parts = name.trim().split(' ');
    if (parts.length >= 2) return `${parts[0]} ${parts[parts.length - 1][0]}.`;
    return parts[0];
  };

  const campuses = ['All', 'FAST-NUCES', 'NUST', 'GIKI', 'LUMS', 'NED'];

  const filtered = captains.filter((c) => {
    if (selectedCampus === 'All') return true;
    return c.institution?.toUpperCase().includes(selectedCampus.toUpperCase());
  });

  return (
    <div data-student-page="arena" className="max-w-[880px] mx-auto py-8 px-4 sm:px-6 pb-24 flex flex-col gap-6">
      <PageMeta
        title="National Boardly Examiner Leaderboard — Boardly"
        description="View top Boardly Examiners across Pakistan ranked by verified student activations and live mock participation."
        canonicalPath="/examiners/leaderboard"
        noindex={true}
      />
      <Link
        to="/examiners"
        className="glass-pill px-3.5 py-1.5 text-xs text-[var(--muted)] hover:text-[var(--text)] transition-colors self-start"
      >
        <ArrowLeft size={15} />
        <span>Back to Boardly Examiners</span>
      </Link>

      {/* Hero Header */}
      <div className="glass-panel p-8 sm:p-10 rounded-[32px] text-center flex flex-col items-center gap-3">
        <div className="w-13 h-13 rounded-full bg-[var(--warning-bg)] border border-[var(--warning-border)] flex items-center justify-center text-[var(--warning)] shadow-sm">
          <Trophy size={26} />
        </div>

        <h1
          className="text-2xl sm:text-4xl font-extrabold text-[var(--text)] font-dot tracking-tight"
          style={{ fontFamily: 'var(--font-dot)', letterSpacing: '0.01em' }}
        >
          National Boardly Examiner Leaderboard
        </h1>
        <p className="text-sm text-[var(--muted)] max-w-lg leading-relaxed">
          Top Boardly Examiners across Pakistan ranked by verified student activations and live mock participation.
        </p>

        {/* Campus Filter Chips */}
        <div className="flex flex-wrap gap-2 justify-center mt-2">
          {campuses.map((camp) => {
            const active = selectedCampus === camp;
            return (
              <button
                key={camp}
                type="button"
                onClick={() => setSelectedCampus(camp)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-[var(--warning-bg)] text-[var(--warning)] border border-[var(--warning-border)] shadow-sm'
                    : 'glass-pill text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {camp}
              </button>
            );
          })}
        </div>
      </div>

      {/* Leaderboard Table / Cards */}
      <div className="glass-panel p-4 sm:p-6 rounded-[28px] flex flex-col gap-2.5">
        {loading ? (
          <LineLoader context="dashboard" variant="section" />
        ) : filtered.length === 0 ? (
          <div className="text-center py-12 px-4 text-[var(--muted)]">
            <Building2 size={36} className="mx-auto mb-2 opacity-40" />
            <p className="text-sm font-semibold text-[var(--text)]">No examiners registered under {selectedCampus} yet</p>
            <p className="text-xs mt-1">Be the first Boardly Examiner to represent your campus!</p>
          </div>
        ) : (
          filtered.map((cap, idx) => {
            const rank = cap.rank ?? idx + 1;
            const isTop3 = rank <= 3;
            const rankColor = rank === 1 ? 'var(--warning)' : rank === 2 ? 'var(--text-secondary)' : rank === 3 ? 'var(--accent-text)' : 'var(--text-muted)';

            return (
              <div
                key={cap.id}
                className={`flex items-center justify-between p-3.5 sm:p-4 rounded-2xl transition-all duration-200 ${
                  isTop3
                    ? 'glass-row border-[var(--warning-border)] bg-[var(--warning-bg)]'
                    : 'glass-row hover:bg-[var(--surface-hover)]'
                }`}
              >
                {/* Left: Rank & Examiner details */}
                <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                  <div
                    className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-extrabold shrink-0 font-dot"
                    style={{ color: rankColor }}
                  >
                    {rank === 1 ? <Trophy size={18} /> : rank <= 3 ? <Medal size={18} /> : `#${rank}`}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm sm:text-base font-bold text-[var(--text)] truncate">
                        {maskName(cap.studentName)}
                      </p>
                      <UserBadges
                        uid={(cap as any).userId || (cap as any).uid || cap.id}
                        isExaminer
                        size="xs"
                      />
                    </div>
                    <p className="text-xs text-[var(--muted)] mt-0.5 truncate">
                      {cap.institution ?? 'University Campus'} {cap.city ? `· ${cap.city}` : ''}
                    </p>
                  </div>
                </div>

                {/* Right: Activations & Points */}
                <div className="text-right shrink-0 pl-3">
                  <p className="font-dot text-sm sm:text-base font-extrabold text-[var(--warning)]">
                    {cap.points?.toLocaleString() ?? 0} pts
                  </p>
                  <p className="text-[11px] text-[var(--muted)]">
                    {`${cap.activeUsersCount ?? 0} active students`}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
