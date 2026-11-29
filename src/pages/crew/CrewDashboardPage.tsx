import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { QueryDocumentSnapshot } from 'firebase/firestore';
import { useAuth } from '@/contexts/AuthContext';
import { useAuthGate } from '@/contexts/AuthGateContext';
import { useUserProfile } from '@/hooks/useUserProfile';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { useBodyScrollLock } from '@/utils/scrollLock';
import { useSmartBack } from '@/utils/homeUrl';
import { PageMeta } from '@/components/ui/PageMeta';
import { getDisplayName } from '@/utils/displayName';
import {
  createBoardlyCrew,
  deleteCrewChatMessage,
  fetchOlderCrewMessages,
  fetchRankedPublicCrews,
  getLocalDayKey,
  heartbeatCrewPresence,
  joinBoardlyCrewByCode,
  joinOrRequestBoardlyCrew,
  leaveBoardlyCrew,
  markCrewChatRead,
  respondToCrewJoinRequest,
  sendCrewChatMessage,
  sendCrewMemberNudge,
  setCrewTypingState,
  submitNakamaApplication,
  subscribeCrewActivity,
  subscribeCrewJoinRequests,
  subscribeCrewMessages,
  subscribeCrewReadStates,
  subscribeCrewTodayNudges,
  subscribeMyNakamaApplication,
  subscribeUserCrew,
  subscribeUserCrewGifs,
  syncOwnTodayStudyToCrew,
  withdrawNakamaApplication,
  type BoardlyCrew,
  type BoardlyCrewMember,
  type CrewActivityItem,
  type CrewChatMessage,
  type CrewGifPayload,
  type CrewJoinRequestDoc,
  type CrewReadState,
  type CrewTrack,
  type NakamaApplicationDoc,
  type RankedCrewSummary,
} from '@/services/boardlyCrewService';
import type { MatrixAvatarVariant } from '@/lib/matrixAvatarsData';
import { MyCrewTab } from '@/components/crew/MyCrewTab';
import { CrewChatsTab } from '@/components/crew/CrewChatsTab';
import { FindCrewTab } from '@/components/crew/FindCrewTab';
import { CrewGroupChatModal } from '@/components/crew/CrewGroupChatModal';
import { CreateCrewSheet } from '@/components/crew/CreateCrewSheet';
import { NakamaCaptainSheet } from '@/components/crew/NakamaCaptainSheet';
import { GifStudioSheet } from '@/components/crew/GifStudioSheet';
import { PlusUpgradeSheet } from '@/components/crew/PlusUpgradeSheet';

type CrewTabKey = 'my' | 'chats' | 'find';

const MESSAGE_PAGE_SIZE = 30;
const PRESENCE_INTERVAL_MS = 120_000;

export function CrewDashboardPage() {
  const { user, isGuest, isAdmin, isSuperAdmin, isCaptain } = useAuth();
  const { requireAuth } = useAuthGate();
  const { profile } = useUserProfile();
  const { plan: effectivePlan, isPlus } = useEffectivePlan();
  const handleBack = useSmartBack('/dashboard');

  const uid = user && !isGuest ? user.uid : '';
  const displayName = useMemo(() => {
    if (!user) return 'Student';
    return getDisplayName(profile, user);
  }, [profile, user]);

  const userAvatarKey = (profile as any)?.avatarKey as string | undefined;
  const userAvatarVariant = (profile as any)?.avatarVariant as MatrixAvatarVariant | undefined;
  const userStreak = Number((profile as any)?.streak ?? (profile as any)?.currentStreak ?? 0);
  const profileCrewId = (profile as any)?.crewId as string | null | undefined;
  const isSystemCaptain = Boolean(
    isCaptain || (profile as any)?.role === 'captain' || isAdmin || isSuperAdmin
  );

  // Active tab & sliding indicator
  const [activeTab, setActiveTab] = useState<CrewTabKey>('my');
  const tabRefs = useRef<Record<CrewTabKey, HTMLButtonElement | null>>({
    my: null,
    chats: null,
    find: null,
  });
  const [indStyle, setIndStyle] = useState<{ left: number; width: number }>({ left: 0, width: 0 });

  // Core crew state
  const [crew, setCrew] = useState<BoardlyCrew | null>(null);
  const [crewLoaded, setCrewLoaded] = useState(false);
  const [readStates, setReadStates] = useState<Record<string, CrewReadState>>({});
  const [nudgedToday, setNudgedToday] = useState<Set<string>>(() => new Set());
  const [activity, setActivity] = useState<CrewActivityItem[]>([]);
  const [joinRequests, setJoinRequests] = useState<CrewJoinRequestDoc[]>([]);

  // Chat messages (real-time tail + paginated older messages)
  const [recentMessages, setRecentMessages] = useState<CrewChatMessage[]>([]);
  const [olderMessages, setOlderMessages] = useState<CrewChatMessage[]>([]);
  const [oldestCursor, setOldestCursor] = useState<QueryDocumentSnapshot | null>(null);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  // Find a crew state
  const [publicCrews, setPublicCrews] = useState<RankedCrewSummary[]>([]);
  const [loadingPublicCrews, setLoadingPublicCrews] = useState(false);
  const [requestedCrewIds, setRequestedCrewIds] = useState<Set<string>>(() => new Set());

  // Nakama Captain application state
  const [nakamaApp, setNakamaApp] = useState<NakamaApplicationDoc | null>(null);

  // Plus-only GIF library
  const [gifLibrary, setGifLibrary] = useState<CrewGifPayload[]>([]);

  // Overlays & modals
  const [chatOpen, setChatOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [applyOpen, setApplyOpen] = useState(false);
  const [gifStudioOpen, setGifStudioOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);

  // Toast feedback
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useBodyScrollLock(
    chatOpen || createOpen || applyOpen || gifStudioOpen || upgradeOpen,
    'boardly-crew-overlay'
  );

  // Sliding tab indicator measurement
  const updateIndicator = useCallback(() => {
    const btn = tabRefs.current[activeTab];
    if (!btn) return;
    setIndStyle({ left: btn.offsetLeft, width: btn.offsetWidth });
  }, [activeTab]);

  useLayoutEffect(() => {
    updateIndicator();
  }, [updateIndicator, crewLoaded]);

  useEffect(() => {
    const onResize = () => updateIndicator();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [updateIndicator]);

  // 1. Subscribe to user's own crew
  useEffect(() => {
    if (!uid) {
      setCrew(null);
      setCrewLoaded(true);
      return;
    }
    setCrewLoaded(false);
    const unsub = subscribeUserCrew(
      uid,
      profileCrewId,
      (nextCrew) => {
        setCrew(nextCrew);
        setCrewLoaded(true);
      },
      () => {
        setCrewLoaded(true);
      }
    );
    return () => unsub();
  }, [uid, profileCrewId]);

  const crewId = crew?.id || null;
  const isCrewCaptain = Boolean(
    crew && uid && (crew.leaderId === uid || crew.captainId === uid || crew.createdBy === uid)
  );
  const canDeleteMessages = Boolean(isCrewCaptain || isAdmin || isSuperAdmin);

  // 2. Subscribe to crew subcollections when in a crew
  useEffect(() => {
    if (!crewId || !uid) {
      setReadStates({});
      setNudgedToday(new Set());
      setActivity([]);
      setJoinRequests([]);
      setRecentMessages([]);
      setOlderMessages([]);
      setOldestCursor(null);
      setHasOlder(false);
      return;
    }

    const dayKey = getLocalDayKey();
    const unsubReads = subscribeCrewReadStates(crewId, setReadStates);
    const unsubNudges = subscribeCrewTodayNudges(crewId, dayKey, setNudgedToday);
    const unsubActivity = subscribeCrewActivity(crewId, setActivity);

    let unsubReqs: (() => void) | null = null;
    if (isCrewCaptain || isAdmin || isSuperAdmin) {
      unsubReqs = subscribeCrewJoinRequests(crewId, setJoinRequests);
    } else {
      setJoinRequests([]);
    }

    const unsubMsgs = subscribeCrewMessages(
      crewId,
      MESSAGE_PAGE_SIZE,
      (msgs, oldestSnap) => {
        setRecentMessages(msgs);
        setOldestCursor((prev) => prev ?? oldestSnap);
        setHasOlder((prev) => prev || msgs.length >= MESSAGE_PAGE_SIZE);
      }
    );

    // Sync today's study count & presence heartbeat
    void syncOwnTodayStudyToCrew({ crewId, uid, displayName });
    void heartbeatCrewPresence(crewId, uid, displayName);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void heartbeatCrewPresence(crewId, uid, displayName);
      }
    }, PRESENCE_INTERVAL_MS);

    return () => {
      unsubReads();
      unsubNudges();
      unsubActivity();
      unsubReqs?.();
      unsubMsgs();
      window.clearInterval(intervalId);
    };
  }, [crewId, uid, displayName, isCrewCaptain, isAdmin, isSuperAdmin]);

  // 3. Subscribe to user's own Nakama Captain application
  useEffect(() => {
    if (!uid) {
      setNakamaApp(null);
      return;
    }
    return subscribeMyNakamaApplication(uid, setNakamaApp);
  }, [uid]);

  // 4. Subscribe to user's Plus-only custom GIF library
  useEffect(() => {
    if (!uid || !isPlus) {
      setGifLibrary([]);
      return;
    }
    return subscribeUserCrewGifs(uid, setGifLibrary);
  }, [uid, isPlus]);

  // 5. Load Pakistan-ranked public crews
  const refreshPublicCrews = useCallback(async () => {
    setLoadingPublicCrews(true);
    try {
      const ranked = await fetchRankedPublicCrews(60);
      setPublicCrews(ranked);
    } catch {
      // keep previous list on transient error
    } finally {
      setLoadingPublicCrews(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'find' || !crewId) {
      void refreshPublicCrews();
    }
  }, [activeTab, crewId, refreshPublicCrews]);

  // Combine older paginated messages + real-time tail (deduplicated)
  const allMessages = useMemo(() => {
    if (olderMessages.length === 0) return recentMessages;
    const seen = new Set<string>();
    const combined: CrewChatMessage[] = [];
    for (const m of [...olderMessages, ...recentMessages]) {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        combined.push(m);
      }
    }
    return combined;
  }, [olderMessages, recentMessages]);

  const lastMessage = allMessages.length > 0 ? allMessages[allMessages.length - 1] : null;

  // Real unread count from readStates[uid].lastReadAtMs
  const unreadCount = useMemo(() => {
    if (!crewId || !uid || chatOpen) return 0;
    const myLastRead = readStates[uid]?.lastReadAtMs || 0;
    let count = 0;
    for (const m of recentMessages) {
      if (m.senderId !== uid && m.createdAtMs > myLastRead) {
        count += 1;
      }
    }
    return count;
  }, [crewId, uid, chatOpen, readStates, recentMessages]);

  // Mark chat read when opening or receiving new messages while open
  useEffect(() => {
    if (chatOpen && crewId && uid) {
      void markCrewChatRead(crewId, uid, displayName);
    }
  }, [chatOpen, crewId, uid, displayName, recentMessages.length]);

  // Handlers
  const handleCopyCode = useCallback(
    (code: string) => {
      if (!code) return;
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(code).catch(() => {});
      }
      showToast(`Invite code ${code} copied`);
    },
    [showToast]
  );

  const handleCreateCrew = useCallback(
    async (params: {
      name: string;
      track: CrewTrack;
      joinMode: 'direct' | 'request';
      minStreak: number;
      avatarKey: string;
      avatarVariant: MatrixAvatarVariant;
    }) => {
      if (!uid) {
        requireAuth('create a Study Crew', () => setCreateOpen(true));
        return;
      }
      const created = await createBoardlyCrew({
        ...params,
        leaderUid: uid,
        leaderName: displayName,
        leaderEmail: user?.email || '',
        leaderAvatarKey: userAvatarKey,
        leaderAvatarVariant: userAvatarVariant,
        leaderStreak: userStreak,
      });
      setCrew(created);
      setActiveTab('my');
      showToast(`${created.name} created · Code ${created.code}`);
      void refreshPublicCrews();
    },
    [
      uid,
      displayName,
      user?.email,
      userAvatarKey,
      userAvatarVariant,
      userStreak,
      requireAuth,
      showToast,
      refreshPublicCrews,
    ]
  );

  const handleJoinByCode = useCallback(
    async (code: string) => {
      if (!uid) {
        requireAuth(`join crew ${code}`, () => {});
        return;
      }
      try {
        const res = await joinBoardlyCrewByCode({
          code,
          uid,
          displayName,
          email: user?.email || '',
          userStreak,
          avatarKey: userAvatarKey,
          avatarVariant: userAvatarVariant,
        });
        if (res.status === 'joined') {
          setCrew(res.crew);
          setActiveTab('my');
          showToast(`Joined ${res.crew.name}`);
        } else if (res.status === 'requested') {
          setRequestedCrewIds((prev) => new Set(prev).add(res.crew.id));
          showToast(`Join request sent to ${res.crew.name}`);
        }
        void refreshPublicCrews();
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : 'Could not join crew.');
      }
    },
    [
      uid,
      displayName,
      user?.email,
      userStreak,
      userAvatarKey,
      userAvatarVariant,
      requireAuth,
      showToast,
      refreshPublicCrews,
    ]
  );

  const handleJoinOrRequestCrew = useCallback(
    async (target: RankedCrewSummary) => {
      if (!uid) {
        requireAuth(`join ${target.name}`, () => {});
        return;
      }
      try {
        const alreadyRequested = requestedCrewIds.has(target.id);
        const res = await joinOrRequestBoardlyCrew({
          crew: target,
          uid,
          displayName,
          email: user?.email || '',
          userStreak,
          avatarKey: userAvatarKey,
          avatarVariant: userAvatarVariant,
          alreadyRequested,
        });
        if (res.status === 'joined') {
          setCrew(res.crew);
          setActiveTab('my');
          showToast(`Joined ${target.name}`);
        } else if (res.status === 'requested') {
          setRequestedCrewIds((prev) => new Set(prev).add(target.id));
          showToast(`Request sent to ${target.name}`);
        } else if (res.status === 'cancelled') {
          setRequestedCrewIds((prev) => {
            const next = new Set(prev);
            next.delete(target.id);
            return next;
          });
          showToast(`Cancelled request to ${target.name}`);
        }
        void refreshPublicCrews();
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : 'Action failed.');
      }
    },
    [
      uid,
      displayName,
      user?.email,
      userStreak,
      userAvatarKey,
      userAvatarVariant,
      requestedCrewIds,
      requireAuth,
      showToast,
      refreshPublicCrews,
    ]
  );

  const handleNudge = useCallback(
    async (member: BoardlyCrewMember) => {
      if (!crew || !uid) return;
      try {
        await sendCrewMemberNudge({
          crewId: crew.id,
          crewName: crew.name,
          fromUid: uid,
          fromName: displayName,
          targetUid: member.uid,
          targetName: member.displayName,
        });
        showToast(`Nudged ${member.displayName}`);
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : 'Could not send nudge.');
      }
    },
    [crew, uid, displayName, showToast]
  );

  const handleRespondJoinRequest = useCallback(
    async (reqDoc: CrewJoinRequestDoc, action: 'approve' | 'reject') => {
      if (!crew) return;
      try {
        await respondToCrewJoinRequest({ crew, request: reqDoc, action });
        showToast(
          action === 'approve'
            ? `Approved ${reqDoc.displayName}`
            : `Declined ${reqDoc.displayName}`
        );
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : 'Could not update request.');
      }
    },
    [crew, showToast]
  );

  const handleLeaveCrew = useCallback(async () => {
    if (!crew || !uid) return;
    try {
      await leaveBoardlyCrew(crew, uid);
      setCrew(null);
      setChatOpen(false);
      showToast('Left crew');
      void refreshPublicCrews();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Could not leave crew.');
    }
  }, [crew, uid, showToast, refreshPublicCrews]);

  const handleLoadOlder = useCallback(async () => {
    if (!crewId || !oldestCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const { messages, oldestSnap } = await fetchOlderCrewMessages(
        crewId,
        oldestCursor,
        MESSAGE_PAGE_SIZE
      );
      if (messages.length > 0) {
        setOlderMessages((prev) => [...messages, ...prev]);
      }
      setOldestCursor(oldestSnap);
      setHasOlder(messages.length >= MESSAGE_PAGE_SIZE && Boolean(oldestSnap));
    } catch {
      setHasOlder(false);
    } finally {
      setLoadingOlder(false);
    }
  }, [crewId, oldestCursor, loadingOlder]);

  const handleSendText = useCallback(
    async (text: string) => {
      if (!crewId || !uid) return;
      try {
        await sendCrewChatMessage({
          crewId,
          senderId: uid,
          senderName: displayName,
          senderAvatarKey: userAvatarKey,
          senderAvatarVariant: userAvatarVariant,
          text,
        });
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : 'Failed to send message.');
      }
    },
    [crewId, uid, displayName, userAvatarKey, userAvatarVariant, showToast]
  );

  const handleSendGif = useCallback(
    async (gif: CrewGifPayload) => {
      if (!crewId || !uid) return;
      if (!isPlus) {
        setGifStudioOpen(false);
        setUpgradeOpen(true);
        return;
      }
      try {
        await sendCrewChatMessage({
          crewId,
          senderId: uid,
          senderName: displayName,
          senderAvatarKey: userAvatarKey,
          senderAvatarVariant: userAvatarVariant,
          gif,
        });
        setGifStudioOpen(false);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Failed to send GIF.';
        if (msg.toLowerCase().includes('plus')) {
          setGifStudioOpen(false);
          setUpgradeOpen(true);
        }
        showToast(msg);
      }
    },
    [crewId, uid, isPlus, displayName, userAvatarKey, userAvatarVariant, showToast]
  );

  const handleTypingChange = useCallback(
    (typing: boolean) => {
      if (!crewId || !uid) return;
      void setCrewTypingState(crewId, uid, displayName, typing);
    },
    [crewId, uid, displayName]
  );

  const handleDeleteMessage = useCallback(
    async (msgId: string) => {
      if (!crewId || !canDeleteMessages) return;
      try {
        await deleteCrewChatMessage(crewId, msgId);
        showToast('Message deleted');
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : 'Could not delete message.');
      }
    },
    [crewId, canDeleteMessages, showToast]
  );

  const handlePressGifButton = useCallback(() => {
    if (!isPlus) {
      setUpgradeOpen(true);
      return;
    }
    setGifStudioOpen(true);
  }, [isPlus]);

  const handleSubmitCaptainApp = useCallback(
    async (params: { track: CrewTrack; pitch: string }) => {
      if (!uid) return;
      await submitNakamaApplication({
        uid,
        displayName,
        email: user?.email || '',
        track: params.track,
        pitch: params.pitch,
      });
      showToast('Nakama Captain application submitted');
    },
    [uid, displayName, user?.email, showToast]
  );

  const handleWithdrawCaptainApp = useCallback(async () => {
    if (!uid) return;
    try {
      await withdrawNakamaApplication(uid);
      showToast('Application withdrawn');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Could not withdraw application.');
    }
  }, [uid, showToast]);

  const handlePressCreatePlus = useCallback(() => {
    if (!uid) {
      requireAuth('create a Study Crew', () => setCreateOpen(true));
      return;
    }
    setCreateOpen(true);
  }, [uid, requireAuth]);

  return (
    <div data-student-page="crew" className="crw-root">
      <PageMeta
        title="Crew — Boardly"
        description="Study together with your Boardly Crew, track daily streaks and weekly MCQs, and chat with your squad."
      />

      <div className="crw-wrap">
        {/* Header: Back button, BOARDLY eyebrow, Crew Doto title, + Create button */}
        <header className="crw-hd">
          <div className="crw-hd-l">
            <button
              type="button"
              className="crw-ic"
              aria-label="Go back"
              onClick={handleBack}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
            <div>
              <div className="crw-eb">
                <i className="crw-dt" />
                <span>BOARDLY</span>
              </div>
              <h1 className="crw-d">Crew</h1>
            </div>
          </div>

          <button
            type="button"
            className="crw-ic"
            aria-label="Create a crew"
            title="Create a crew"
            onClick={handlePressCreatePlus}
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </button>
        </header>

        {/* Signed-out / Guest prompt */}
        {!uid ? (
          <div className="crw-c crw-in" style={{ marginTop: 18 }}>
            <div className="crw-sh">
              <h2>Sign in to access Crew</h2>
            </div>
            <p className="crw-emp" style={{ paddingTop: 6, paddingBottom: 14 }}>
              Log in with your Boardly account to create or join a study crew, track daily streaks with friends, and chat with your squad.
            </p>
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <button
                type="button"
                className="crw-pb"
                onClick={() => requireAuth('access Study Crew', () => {})}
              >
                Sign in to continue
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* 3 Tabs with sliding red underline */}
            <nav className="crw-tabs" role="tablist" aria-label="Crew sections">
              <button
                ref={(el) => {
                  tabRefs.current.my = el;
                }}
                type="button"
                role="tab"
                aria-selected={activeTab === 'my'}
                className={`crw-tb ${activeTab === 'my' ? 'on' : ''}`}
                onClick={() => setActiveTab('my')}
              >
                My crew
              </button>

              <button
                ref={(el) => {
                  tabRefs.current.chats = el;
                }}
                type="button"
                role="tab"
                aria-selected={activeTab === 'chats'}
                className={`crw-tb ${activeTab === 'chats' ? 'on' : ''}`}
                onClick={() => setActiveTab('chats')}
              >
                <span>Chats</span>
                {unreadCount > 0 && (
                  <span className="crw-nb">{unreadCount > 99 ? '99+' : unreadCount}</span>
                )}
              </button>

              <button
                ref={(el) => {
                  tabRefs.current.find = el;
                }}
                type="button"
                role="tab"
                aria-selected={activeTab === 'find'}
                className={`crw-tb ${activeTab === 'find' ? 'on' : ''}`}
                onClick={() => setActiveTab('find')}
              >
                Find a crew
              </button>

              <span
                className="crw-ind"
                style={{
                  transform: `translateX(${indStyle.left}px)`,
                  width: `${indStyle.width}px`,
                }}
              />
            </nav>

            {/* Tab panels */}
            {!crewLoaded && activeTab === 'my' ? (
              <div className="crw-pan">
                <div className="crw-c">
                  <p className="crw-emp">Loading your crew…</p>
                </div>
              </div>
            ) : activeTab === 'my' ? (
              <MyCrewTab
                crew={crew}
                currentUid={uid}
                readStates={readStates}
                nudgedToday={nudgedToday}
                activity={activity}
                joinRequests={joinRequests}
                isCaptain={isCrewCaptain}
                onOpenChat={() => setChatOpen(true)}
                onOpenCreate={() => setCreateOpen(true)}
                onOpenFind={() => setActiveTab('find')}
                onJoinByCode={handleJoinByCode}
                onCopyCode={handleCopyCode}
                onNudge={handleNudge}
                onRespondJoinRequest={handleRespondJoinRequest}
                onLeaveCrew={handleLeaveCrew}
              />
            ) : activeTab === 'chats' ? (
              <CrewChatsTab
                crew={crew}
                currentUid={uid}
                readStates={readStates}
                lastMessage={lastMessage}
                unreadCount={unreadCount}
                onOpenChat={() => setChatOpen(true)}
                onOpenFind={() => setActiveTab('find')}
                onOpenCreate={() => setCreateOpen(true)}
              />
            ) : (
              <FindCrewTab
                crews={publicCrews}
                loading={loadingPublicCrews}
                currentCrewId={crewId}
                currentUserStreak={userStreak}
                isSystemCaptain={isSystemCaptain}
                nakamaApp={nakamaApp}
                requestedCrewIds={requestedCrewIds}
                onOpenApplyCaptain={() => setApplyOpen(true)}
                onWithdrawCaptainApp={handleWithdrawCaptainApp}
                onOpenCreateCrew={() => setCreateOpen(true)}
                onJoinByCode={handleJoinByCode}
                onJoinOrRequestCrew={handleJoinOrRequestCrew}
              />
            )}
          </>
        )}
      </div>

      {/* Full-screen Crew Group Chat Overlay */}
      {crew && uid && (
        <CrewGroupChatModal
          open={chatOpen}
          crew={crew}
          currentUid={uid}
          isPlus={isPlus}
          canDeleteMessages={canDeleteMessages}
          messages={allMessages}
          hasOlder={hasOlder}
          loadingOlder={loadingOlder}
          readStates={readStates}
          onClose={() => setChatOpen(false)}
          onLoadOlder={handleLoadOlder}
          onSendText={handleSendText}
          onTypingChange={handleTypingChange}
          onDeleteMessage={handleDeleteMessage}
          onPressGifButton={handlePressGifButton}
        />
      )}

      {/* Create Crew Sheet */}
      <CreateCrewSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreate={handleCreateCrew}
      />

      {/* Nakama Captain Application Sheet */}
      <NakamaCaptainSheet
        open={applyOpen}
        defaultTrack={crew?.track || 'FSC'}
        onClose={() => setApplyOpen(false)}
        onSubmit={handleSubmitCaptainApp}
      />

      {/* Plus-only GIF Studio Sheet */}
      {uid && (
        <GifStudioSheet
          open={gifStudioOpen}
          uid={uid}
          isPlus={isPlus}
          library={gifLibrary}
          onClose={() => setGifStudioOpen(false)}
          onRequireUpgrade={() => {
            setGifStudioOpen(false);
            setUpgradeOpen(true);
          }}
          onSendGif={handleSendGif}
        />
      )}

      {/* Plus Upgrade Sheet (for Free / Pro users tapping GIF) */}
      <PlusUpgradeSheet
        open={upgradeOpen}
        currentPlan={effectivePlan}
        onClose={() => setUpgradeOpen(false)}
      />

      {/* Toast feedback */}
      <div className={`crw-toast ${toastMsg ? 'on' : ''}`} role="status" aria-live="polite">
        {toastMsg || ''}
      </div>
    </div>
  );
}

export default CrewDashboardPage;
