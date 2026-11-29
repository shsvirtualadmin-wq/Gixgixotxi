import React, { useState } from 'react';
import {
  formatRelativeTime,
  getLocalDayKey,
  CREW_MAX_PAID_MEMBERS,
  type BoardlyCrew,
  type BoardlyCrewMember,
  type CrewActivityItem,
  type CrewJoinRequestDoc,
  type CrewReadState,
} from '@/services/boardlyCrewService';
import { CrewPresetAvatar } from './CrewAvatar';

interface MyCrewTabProps {
  crew: BoardlyCrew | null;
  currentUid: string;
  readStates: Record<string, CrewReadState>;
  nudgedToday: Set<string>;
  activity: CrewActivityItem[];
  joinRequests: CrewJoinRequestDoc[];
  isCaptain: boolean;
  onOpenChat: () => void;
  onOpenCreate: () => void;
  onOpenFind: () => void;
  onJoinByCode: (code: string) => Promise<void>;
  onCopyCode: (code: string) => void;
  onNudge: (member: BoardlyCrewMember) => Promise<void>;
  onRespondJoinRequest: (req: CrewJoinRequestDoc, action: 'approve' | 'reject') => Promise<void>;
  onLeaveCrew: () => Promise<void>;
}

const ONLINE_WINDOW_MS = 5 * 60 * 1000;

export const MyCrewTab: React.FC<MyCrewTabProps> = ({
  crew,
  currentUid,
  readStates,
  nudgedToday,
  activity,
  joinRequests,
  isCaptain,
  onOpenChat,
  onOpenCreate,
  onOpenFind,
  onJoinByCode,
  onCopyCode,
  onNudge,
  onRespondJoinRequest,
  onLeaveCrew,
}) => {
  const [codeInput, setCodeInput] = useState('');
  const [joiningCode, setJoiningCode] = useState(false);
  const [nudgingUid, setNudgingUid] = useState<string | null>(null);
  const [leaveConfirm, setLeaveConfirm] = useState(false);

  const todayKey = getLocalDayKey();
  const nowMs = Date.now();

  if (!crew) {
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
        <div className="crw-c crw-hero crw-in" style={{ '--i': 0 } as React.CSSProperties}>
          <div className="crw-hr">
            <div>
              <small>No crew yet</small>
              <h2>Create or Join a Squad</h2>
              <span className="crw-tg">Study together · 5 free · up to 10 with Crew Pass</span>
            </div>
          </div>

          <p className="crw-td" style={{ opacity: 0.85, marginTop: 14 }}>
            Form a focused squad, keep your daily crew streak alive, nudge teammates, and chat in one crew room.
          </p>

          <div className="crw-acts">
            <button type="button" className="crw-pb" onClick={onOpenCreate}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                <path d="M12 5v14M5 12h14" />
              </svg>
              Create a crew
            </button>
            <button type="button" className="crw-sb" onClick={onOpenFind}>
              Browse crews
            </button>
          </div>
        </div>

        <section className="crw-c crw-in" style={{ '--i': 1 } as React.CSSProperties}>
          <div className="crw-sh">
            <h2>Join with 6-character code</h2>
            <span>Invite code</span>
          </div>
          <p className="crw-note" style={{ margin: '0 0 10px' }}>
            Got a code from a friend (like CRW123)? Enter it below to join straight away.
          </p>
          <form onSubmit={handleCodeSubmit} style={{ display: 'flex', gap: 8 }}>
            <input
              type="text"
              className="crw-fi"
              style={{
                marginTop: 0,
                flex: 1,
                textTransform: 'uppercase',
                letterSpacing: '0.12em',
                fontWeight: 700,
              }}
              maxLength={10}
              placeholder="6-char code (e.g. CRW123)"
              aria-label="Crew invite code"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
            />
            <button
              type="submit"
              className="crw-pb"
              style={{ height: 50, padding: '0 22px', flex: 'none' }}
              disabled={!codeInput.trim() || joiningCode}
            >
              {joiningCode ? 'Joining...' : 'Join'}
            </button>
          </form>
        </section>
      </div>
    );
  }

  const members = crew.members;
  const didStudyToday = (m: BoardlyCrewMember) =>
    m.lastStudiedDay === todayKey && Number(m.todayMcqs || 0) > 0;
  const isOnline = (uid: string) => {
    if (uid === currentUid) return true;
    const st = readStates[uid];
    return Boolean(st && nowMs - st.onlineAtMs < ONLINE_WINDOW_MS);
  };

  const studiedCount = members.filter(didStudyToday).length;
  const progressPct = Math.min(100, Math.round((crew.weeklyMcqs / Math.max(1, crew.goalQuestions)) * 100));
  const solo = members.length === 1;

  return (
    <div className="crw-pan crw-grid-my">
      {/* Left column on desktop: Hero Card */}
      <div>
        <div className="crw-c crw-hero crw-in" style={{ '--i': 0 } as React.CSSProperties}>
          <div className="crw-hr">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
              <CrewPresetAvatar
                seed={crew.id}
                avatarKey={crew.avatarKey}
                avatarVariant={crew.avatarVariant}
                size={46}
              />
              <div style={{ minWidth: 0 }}>
                <small>Your crew</small>
                <h2 style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {crew.name}
                </h2>
                <span className="crw-tg">{crew.track}</span>
              </div>
            </div>

            <button
              type="button"
              className="crw-rb"
              aria-label="Copy invite code"
              onClick={() => onCopyCode(crew.code)}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <rect x="9" y="9" width="11" height="11" rx="2" />
                <path d="M5 15V6a2 2 0 012-2h9" />
              </svg>
            </button>
          </div>

          <div className="crw-big">
            <b className={`crw-d${crew.streak === 0 ? ' z' : ''}`}>{crew.streak}</b>
            <span>day crew streak</span>
          </div>

          <div className="crw-avr">
            {members.map((m, i) => {
              const studied = didStudyToday(m);
              const live = isOnline(m.uid);
              return (
                <div
                  key={m.uid}
                  className={`crw-av${studied ? ' ok' : ''}${live ? ' live' : ''}`}
                  style={{ '--i': i } as React.CSSProperties}
                  title={m.displayName}
                >
                  <CrewPresetAvatar
                    seed={m.uid}
                    avatarKey={m.avatarKey}
                    avatarVariant={m.avatarVariant}
                    size={42}
                  />
                  {studied ? (
                    <span className="crw-tick" style={{ '--c': 'var(--crw-red)' } as React.CSSProperties}>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 12.5l4.5 4.5L19 7.5" />
                      </svg>
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>

          <p className="crw-td">
            {studiedCount} of {members.length} studied today
          </p>

          <div className="crw-gl">
            <span>Crew goal this week</span>
            <span>
              {crew.weeklyMcqs} / {crew.goalQuestions} MCQs
            </span>
          </div>
          <div className="crw-bar" aria-hidden="true">
            <i style={{ width: `${progressPct}%` }} />
          </div>

          <div className="crw-acts">
            <button type="button" className="crw-pb" onClick={onOpenChat}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 5h16v11H9l-5 4z" />
              </svg>
              Crew chat
            </button>
            <button type="button" className="crw-sb" onClick={() => onCopyCode(crew.code)}>
              Code {crew.code}
            </button>
          </div>
        </div>
      </div>

      {/* Right column on desktop: Members, Join Requests (if Captain), Crew Activity */}
      <div>
        {/* Pending Join Requests (Captains only) */}
        {isCaptain && joinRequests.length > 0 ? (
          <section className="crw-c crw-in" style={{ '--i': 1 } as React.CSSProperties}>
            <div className="crw-sh">
              <h2>Join requests</h2>
              <span>{joinRequests.length} pending</span>
            </div>
            {joinRequests.map((req) => (
              <div key={req.uid} className="crw-mr">
                <CrewPresetAvatar
                  seed={req.uid}
                  avatarKey={req.avatarKey}
                  avatarVariant={req.avatarVariant}
                  size={40}
                />
                <div className="crw-mx">
                  <b>{req.displayName}</b>
                  <small>{req.streak} day streak</small>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="crw-sb red"
                    onClick={() => void onRespondJoinRequest(req, 'approve')}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    className="crw-sb"
                    onClick={() => void onRespondJoinRequest(req, 'reject')}
                  >
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </section>
        ) : null}

        {/* Members Card */}
        <section className="crw-c crw-in" style={{ '--i': 1 } as React.CSSProperties}>
          <div className="crw-sh">
            <h2>Members</h2>
            <span>
              {members.length} of {CREW_MAX_PAID_MEMBERS}
            </span>
          </div>

          {members.map((m) => {
            const isMe = m.uid === currentUid;
            const studied = didStudyToday(m);
            const live = isOnline(m.uid);
            const alreadyNudged = nudgedToday.has(m.uid);

            return (
              <div key={m.uid} className="crw-mr">
                <div className={`crw-av-wrap${live ? ' live' : ''}`}>
                  <CrewPresetAvatar
                    seed={m.uid}
                    avatarKey={m.avatarKey}
                    avatarVariant={m.avatarVariant}
                    size={42}
                  />
                </div>
                <div className="crw-mx">
                  <b>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {isMe ? `${m.displayName} (You)` : m.displayName}
                    </span>
                    {m.role === 'captain' ? <span className="crw-rl">Captain</span> : null}
                  </b>
                  <small>
                    {studied
                      ? `Solved ${m.todayMcqs} MCQs today`
                      : 'Not studied yet today'}
                  </small>
                </div>

                {!studied && !isMe ? (
                  <button
                    type="button"
                    className={`crw-sb nd${alreadyNudged ? ' sent on' : ''}`}
                    disabled={alreadyNudged || nudgingUid === m.uid}
                    onClick={async () => {
                      setNudgingUid(m.uid);
                      try {
                        await onNudge(m);
                      } finally {
                        setNudgingUid(null);
                      }
                    }}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M6 16v-5a6 6 0 0112 0v5l1.5 2h-15zM10 21h4" />
                    </svg>
                    {alreadyNudged ? 'Nudged' : 'Nudge'}
                  </button>
                ) : null}
              </div>
            );
          })}

          {solo ? (
            <p className="crw-emp">Share code {crew.code} to fill your crew.</p>
          ) : null}
        </section>

        {/* Crew Activity Card */}
        <section className="crw-c crw-in" style={{ '--i': 2 } as React.CSSProperties}>
          <div className="crw-sh">
            <h2>Crew activity</h2>
          </div>

          {activity.length > 0 ? (
            activity.map((item) => (
              <div key={item.id} className="crw-fd">
                <span>{item.text}</span>
                <small>{formatRelativeTime(item.createdAtMs)}</small>
              </div>
            ))
          ) : (
            <p className="crw-emp">No activity yet today. Solve an MCQ to start it off.</p>
          )}
        </section>

        {/* Leave Crew footer control */}
        <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          {leaveConfirm ? (
            <>
              <button type="button" className="crw-sb" onClick={() => setLeaveConfirm(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="crw-sb red"
                onClick={async () => {
                  setLeaveConfirm(false);
                  await onLeaveCrew();
                }}
              >
                Confirm leave crew
              </button>
            </>
          ) : (
            <button type="button" className="crw-sb" onClick={() => setLeaveConfirm(true)}>
              Leave crew
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default MyCrewTab;
