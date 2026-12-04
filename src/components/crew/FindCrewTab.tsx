import React, { useMemo, useState } from 'react';
import {
  CREW_TRACKS,
  CREW_MAX_PAID_MEMBERS,
  type CrewTrack,
  type NakamaApplicationDoc,
  type RankedCrewSummary,
} from '@/services/boardlyCrewService';
import { CrewPresetAvatar } from './CrewAvatar';

interface FindCrewTabProps {
  crews: RankedCrewSummary[];
  loading: boolean;
  error?: string | null;
  onRetry?: () => void;
  currentCrewId: string | null;
  currentUserStreak: number;
  isSystemCaptain: boolean;
  nakamaApp: NakamaApplicationDoc | null;
  requestedCrewIds: Set<string>;
  onOpenApplyCaptain: () => void;
  onWithdrawCaptainApp: () => Promise<void>;
  onOpenCreateCrew: () => void;
  onJoinByCode: (code: string) => Promise<void>;
  onJoinOrRequestCrew: (crew: RankedCrewSummary) => Promise<void>;
}

export const FindCrewTab: React.FC<FindCrewTabProps> = ({
  crews,
  loading,
  error = null,
  onRetry,
  currentCrewId,
  currentUserStreak,
  isSystemCaptain,
  nakamaApp,
  requestedCrewIds,
  onOpenApplyCaptain,
  onWithdrawCaptainApp,
  onOpenCreateCrew,
  onJoinByCode,
  onJoinOrRequestCrew,
}) => {
  const [search, setSearch] = useState('');
  const [trackFilter, setTrackFilter] = useState<'All' | CrewTrack>('All');
  const [codeInput, setCodeInput] = useState('');
  const [joiningCode, setJoiningCode] = useState(false);
  const [busyCrewId, setBusyCrewId] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return crews.filter((c) => {
      if (trackFilter !== 'All' && c.track !== trackFilter) return false;
      if (q && !c.name.toLowerCase().includes(q) && !c.code.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [crews, search, trackFilter]);

  const handleCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeInput.trim() || joiningCode) return;
    setJoiningCode(true);
    try {
      await onJoinByCode(codeInput.trim().toUpperCase());
      setCodeInput('');
    } finally {
      setJoiningCode(false);
    }
  };

  return (
    <div className="crw-pan">
      {/* 1. Nakama Captain Application Card (Quiz Host role — independent from Crew Admin) */}
      <div className="crw-c crw-nkc crw-in" style={{ '--i': 0 } as React.CSSProperties}>
        {isSystemCaptain || nakamaApp?.status === 'approved' ? (
          <>
            <div className="crw-mx">
              <b>
                Nakama Captain <span className="crw-rl">Active</span>
              </b>
              <small>Create live quizzes in Grand Line and earn up to 5000 kobans per month.</small>
            </div>
            <a href="/dashboard/captain" className="crw-pb" style={{ textDecoration: 'none' }}>
              Captain Panel
            </a>
          </>
        ) : nakamaApp?.status === 'pending' ? (
          <>
            <div className="crw-mx">
              <b>Application under review</b>
              <small>
                {nakamaApp.subjects ? `${nakamaApp.subjects} · ` : ''}
                {nakamaApp.classLevel || nakamaApp.track} · Pending admin review.
              </small>
            </div>
            <button
              type="button"
              className="crw-sb"
              disabled={withdrawing}
              onClick={async () => {
                setWithdrawing(true);
                try {
                  await onWithdrawCaptainApp();
                } finally {
                  setWithdrawing(false);
                }
              }}
            >
              {withdrawing ? 'Withdrawing...' : 'Withdraw'}
            </button>
          </>
        ) : (
          <>
            <div className="crw-mx">
              <b>Become a Nakama Captain</b>
              <small>
                {nakamaApp?.status === 'rejected'
                  ? `Previous application not selected${
                      nakamaApp.rejectionReason ? `: ${nakamaApp.rejectionReason}` : '.'
                    } You can re-apply anytime.`
                  : 'Become a Nakama Captain: create live quizzes and earn up to 5000 kobans per month.'}
              </small>
            </div>
            <button type="button" className="crw-pb" onClick={onOpenApplyCaptain}>
              Apply as Nakama Captain
            </button>
          </>
        )}
      </div>

      {/* 2. Create or Join a Squad + 6-character code box (preserved from existing Crew page) */}
      <div className="crw-c crw-in" style={{ '--i': 1 } as React.CSSProperties}>
        <div className="crw-sh">
          <h2>Create or Join a Squad</h2>
          <span>6-char code</span>
        </div>
        <form
          onSubmit={handleCodeSubmit}
          style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}
        >
          <input
            type="text"
            className="crw-fi"
            style={{
              marginTop: 0,
              flex: '1 1 160px',
              height: 44,
              textTransform: 'uppercase',
              letterSpacing: '0.1em',
              fontWeight: 700,
            }}
            maxLength={10}
            placeholder="6-char code (e.g. CRW123)"
            aria-label="Join crew by 6-character code"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
          />
          <button
            type="submit"
            className="crw-pb"
            style={{ height: 44, padding: '0 18px' }}
            disabled={!codeInput.trim() || joiningCode}
          >
            {joiningCode ? 'Joining...' : 'Join'}
          </button>
          {!currentCrewId ? (
            <button
              type="button"
              className="crw-sb"
              style={{ height: 44, padding: '0 16px' }}
              onClick={onOpenCreateCrew}
            >
              + Create
            </button>
          ) : null}
        </form>
      </div>

      {/* 3. Search Box & Track Chips */}
      <label className="crw-sr">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="11" cy="11" r="6.5" />
          <path d="M16 16l4.5 4.5" />
        </svg>
        <input
          type="search"
          placeholder="Search by crew name or code"
          aria-label="Search crews by name or code"
          autoComplete="off"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>

      <div className="crw-chs" role="group" aria-label="Filter by track">
        {(['All', ...CREW_TRACKS] as const).map((t) => (
          <button
            key={t}
            type="button"
            className="crw-ch"
            aria-pressed={trackFilter === t}
            onClick={() => setTrackFilter(t)}
          >
            {t}
          </button>
        ))}
      </div>

      {/* 4. Ranked Pakistan Crew Cards */}
      {loading && crews.length === 0 ? (
        <div className="crw-c">
          <p className="crw-emp">Loading crews across Pakistan...</p>
        </div>
      ) : error && crews.length === 0 ? (
        <div className="crw-c">
          <p className="crw-emp" style={{ paddingBottom: 10 }}>{error}</p>
          {onRetry ? (
            <div style={{ display: 'flex', justifyContent: 'center', paddingBottom: 6 }}>
              <button type="button" className="crw-pb" onClick={onRetry}>
                Retry
              </button>
            </div>
          ) : null}
        </div>
      ) : crews.length === 0 ? (
        <div className="crw-c">
          <p className="crw-emp" style={{ paddingBottom: 12 }}>
            No crews yet. Create one.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', paddingBottom: 6 }}>
            <button type="button" className="crw-pb" onClick={onOpenCreateCrew}>
              Create a crew
            </button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="crw-c">
          <p className="crw-emp" style={{ paddingBottom: 10 }}>
            No crews match &ldquo;{search.trim() || trackFilter}&rdquo;.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 8, paddingBottom: 6 }}>
            <button
              type="button"
              className="crw-sb"
              onClick={() => {
                setSearch('');
                setTrackFilter('All');
              }}
            >
              Clear filters
            </button>
            {!currentCrewId ? (
              <button type="button" className="crw-pb" onClick={onOpenCreateCrew}>
                Create a crew
              </button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="crw-grid-discover" style={{ marginTop: 12 }}>
          {filtered.map((c, idx) => {
            const isFull = c.memberCount >= c.maxMembers;
            const isMember = c.id === currentCrewId;
            const isRequested = requestedCrewIds.has(c.id);
            const streakUnmet = !isMember && c.minStreak > 0 && currentUserStreak < c.minStreak;

            return (
              <div
                key={c.id}
                className="crw-c crw-in"
                style={{ '--i': Math.min(idx, 8) } as React.CSSProperties}
              >
                <div className="crw-cr">
                  <CrewPresetAvatar
                    seed={c.id}
                    avatarKey={c.avatarKey}
                    avatarVariant={c.avatarVariant}
                    size={48}
                  />
                  <div className="crw-mx">
                    <b>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {c.name}
                      </span>
                      <span
                        className="crw-d"
                        style={{
                          fontSize: 12,
                          color: 'var(--crw-red)',
                          flex: 'none',
                        }}
                      >
                        #{c.pakistanRank}
                      </span>
                    </b>
                    <small>
                      {c.track} · {c.memberCount}/{Math.min(CREW_MAX_PAID_MEMBERS, c.maxMembers)} members
                      {c.code ? ` · ${c.code}` : ''}
                      {c.joinMode === 'request' ? ' · Request' : ''}
                    </small>
                    <small>
                      {c.weeklyMcqs} MCQs this week · {c.score} pts
                      {c.minStreak > 0 ? ` · ${c.minStreak}d+ streak` : ''}
                    </small>
                  </div>

                  {isMember ? (
                    <span className="crw-sb on" style={{ pointerEvents: 'none' }}>
                      Joined
                    </span>
                  ) : (
                    <button
                      type="button"
                      className={`crw-sb${isRequested ? ' on' : isFull ? '' : ' red'}`}
                      disabled={isFull || busyCrewId === c.id}
                      title={
                        streakUnmet
                          ? `Requires ${c.minStreak}-day streak (yours: ${currentUserStreak})`
                          : undefined
                      }
                      onClick={async () => {
                        setBusyCrewId(c.id);
                        try {
                          await onJoinOrRequestCrew(c);
                        } finally {
                          setBusyCrewId(null);
                        }
                      }}
                    >
                      {isFull
                        ? 'Full'
                        : isRequested
                        ? 'Requested'
                        : busyCrewId === c.id
                        ? '...'
                        : 'Join'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default FindCrewTab;
