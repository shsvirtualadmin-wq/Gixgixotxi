import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useUserProfile } from '@/hooks/useUserProfile';
import { useWallet } from '@/hooks/useWallet';
import { resolveCosmeticItemId } from '@/components/ui/BoardlyAvatar';
import { useChatUserProfiles, type ChatUserSeed } from '@/hooks/useChatUserProfiles';
import {
  clearConversationUnreadCount,
  respondToChatRequest,
  type ChatRequest,
} from '@/services/chatService';
import { useUnreadMessagesState } from '@/hooks/useUnreadMessagesCount';
import { formatChatPreview } from '@/utils/chatMediaPreview';
import { getFollowingIds, getUsersByIds } from '@/services/followService';
import { SUPER_ADMIN_NAME, SUPER_ADMIN_UID } from '@/constants/superAdmin';
import type { TargetChatUser } from '@/components/chat/DirectMessageModal';
import { UserBadges } from '@/components/ui/UserBadges';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { ChatIcon } from './ChatIcons';
import { ChatRoomView } from './ChatRoomView';
import { ChatErrorBoundary } from './ChatErrorBoundary';
import type { GroupContactCandidate } from './ChatSheets';
import {
  formatListTimestamp,
  getChatSettings,
  getNameHue,
  getNameInitial,
  isChatMuted,
  subscribeChatSettingsChange,
} from './chatSettingsStore';

export interface MessagesHomeViewProps {
  initialTab?: 'chat' | 'requests';
  initialPartner?: TargetChatUser | null;
  initialConversationId?: string | null;
  initialRequestId?: string | null;
  onPermissionChange?: () => void;
  onCloseModal?: () => void;
}

export const MessagesHomeView: React.FC<MessagesHomeViewProps> = ({
  initialTab = 'chat',
  initialPartner = null,
  initialConversationId = null,
  initialRequestId = null,
  onPermissionChange,
  onCloseModal,
}) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { profile } = useUserProfile();
  const { wallet } = useWallet();
  const currentUid = user?.uid || '';

  const {
    conversations,
    incomingRequests,
    outgoingRequests,
    conversationsError,
    incomingRequestsError,
    outgoingRequestsError,
    requestsLoading,
    unreadByConversationId,
    refreshRequests,
    retryRequests,
    retryConversations,
  } = useUnreadMessagesState();

  const [activeTab, setActiveTab] = useState<'chat' | 'requests'>(
    initialRequestId ? 'requests' : initialTab
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [respondingReqId, setRespondingReqId] = useState<string | null>(null);
  const [requestActionError, setRequestActionError] = useState<string | null>(null);
  const [settingsVersion, setSettingsVersion] = useState(0);
  const [clockTick, setClockTick] = useState(0);

  // Keep relative last-message timestamps updating live every 30 seconds
  useEffect(() => {
    const id = window.setInterval(() => setClockTick((t) => t + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Active opened conversation
  const [activePartner, setActivePartner] = useState<TargetChatUser | null>(
    initialPartner
  );
  const [activeConvId, setActiveConvId] = useState<string | null>(
    initialPartner ? initialConversationId : null
  );

  // Toast
  const [toastMsg, setToastMsg] = useState('');
  const [toastOn, setToastOn] = useState(false);
  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setToastOn(true);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastOn(false), 2100);
  }, []);
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Re-render list when per-chat settings (nicknames, mute, etc.) change
  useEffect(() => {
    return subscribeChatSettingsChange(() => setSettingsVersion((v) => v + 1));
  }, []);

  // Sync deep link props if route changes
  useEffect(() => {
    if (initialRequestId) {
      setActiveTab('requests');
      return;
    }
    setActiveTab(initialTab);
  }, [initialTab, initialRequestId]);

  useEffect(() => {
    if (initialPartner?.uid) {
      setActivePartner(initialPartner);
      setActiveConvId(initialConversationId || null);
    }
  }, [initialPartner, initialConversationId]);

  // Refresh requests whenever user switches to Requests tab
  useEffect(() => {
    if (activeTab === 'requests' && currentUid) {
      void refreshRequests();
    }
  }, [activeTab, currentUid, refreshRequests]);

  // If deep-linked via conversationId without explicit partner object, resolve partner from conversations
  useEffect(() => {
    if (!initialConversationId || activePartner || !currentUid) return;
    const found = conversations.find((c) => c.id === initialConversationId);
    if (!found) return;
    const otherUid = found.participants.find((id) => id !== currentUid);
    if (!otherUid) return;
    const details = found.participantDetails?.[otherUid];
    setActivePartner({
      uid: otherUid,
      displayName:
        details?.displayName ||
        (otherUid === SUPER_ADMIN_UID ? SUPER_ADMIN_NAME : 'Student'),
      avatar: details?.avatar || null,
      frame: details?.frame || null,
      photoURL: details?.photoURL || null,
      role: details?.role || undefined,
    });
    setActiveConvId(found.id);
  }, [initialConversationId, activePartner, currentUid, conversations]);

  // Real contacts for CreateGroupSheet (from conversations + following)
  const [followingPeople, setFollowingPeople] = useState<GroupContactCandidate[]>([]);
  useEffect(() => {
    if (!currentUid) return;
    let active = true;
    void getFollowingIds(currentUid)
      .then((ids) => {
        if (!active || ids.length === 0) return [];
        return getUsersByIds(ids.slice(0, 20));
      })
      .then((users) => {
        if (!active || !users) return;
        setFollowingPeople(
          users.map((u) => ({
            uid: u.uid,
            displayName: u.displayName || u.username || 'Student',
            username: u.username || null,
          }))
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [currentUid]);

  // Collect all user UIDs shown in conversations + requests to hydrate live public profiles
  const profileSeeds = useMemo<ChatUserSeed[]>(() => {
    const map = new Map<string, ChatUserSeed>();
    for (const conv of conversations) {
      const otherUid = conv.participants.find((id) => id !== currentUid);
      if (!otherUid) continue;
      const d = conv.participantDetails?.[otherUid];
      map.set(otherUid, {
        uid: otherUid,
        displayName: d?.displayName,
        avatar: d?.avatar ?? null,
        frame: d?.frame ?? null,
        photoURL: d?.photoURL ?? null,
        role: d?.role ?? null,
      });
    }
    for (const req of incomingRequests) {
      if (req.fromUid && !map.has(req.fromUid)) {
        map.set(req.fromUid, {
          uid: req.fromUid,
          displayName: req.fromName,
          avatar: req.fromAvatar ?? null,
          frame: req.fromFrame ?? null,
          photoURL: req.fromPhotoURL ?? null,
          role: req.fromRole ?? null,
        });
      }
    }
    for (const req of outgoingRequests) {
      if (req.toUid && !map.has(req.toUid)) {
        map.set(req.toUid, {
          uid: req.toUid,
          displayName: req.toName,
          avatar: req.toAvatar ?? null,
          frame: req.toFrame ?? null,
          photoURL: req.toPhotoURL ?? null,
        });
      }
    }
    return Array.from(map.values());
  }, [conversations, incomingRequests, outgoingRequests, currentUid]);

  const resolvedProfiles = useChatUserProfiles(profileSeeds);

  // Enrich conversations with live profiles, per-chat settings, and live timestamps
  const enrichedConversations = useMemo(() => {
    void settingsVersion;
    void clockTick;
    return conversations
      .map((conv) => {
        const partnerUid = conv.participants.find((id) => id !== currentUid) || '';
        if (!partnerUid) return null;
        const details = conv.participantDetails?.[partnerUid];
        const liveProf = resolvedProfiles[partnerUid];
        const rawName =
          liveProf?.displayName ||
          details?.displayName ||
          (partnerUid === SUPER_ADMIN_UID ? SUPER_ADMIN_NAME : 'Student');
        const settings = getChatSettings(currentUid, conv.id);
        const displayName = settings.nick.trim() || rawName;
        const username = liveProf?.username || null;
        const photoURL = liveProf?.photoURL || details?.photoURL || null;
        const unread = Math.max(0, Number(unreadByConversationId[conv.id] || 0));
        const rawPreview = conv.lastMessageText || conv.lastMessage || '';
        const isLastFromMe =
          (conv.lastMessageSenderId || conv.lastSenderId) === currentUid;
        const preview = rawPreview
          ? formatChatPreview({ text: rawPreview, isOwnMessage: isLastFromMe })
          : 'Tap to start chatting';
        const timeLabel = formatListTimestamp(
          conv.lastMessageAtMs,
          conv.lastMessageAt || conv.updatedAt
        );

        return {
          conv,
          partnerUid,
          rawName,
          displayName,
          username,
          photoURL,
          unread,
          preview,
          timeLabel,
          muted: isChatMuted(settings),
          role: liveProf?.role || details?.role || undefined,
          avatar: liveProf?.equippedAvatar || details?.avatar || null,
          frame: liveProf?.equippedFrame || details?.frame || null,
          plusBadge: liveProf?.plusBadge ?? null,
          proBadge: liveProf?.proBadge ?? null,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [conversations, currentUid, resolvedProfiles, settingsVersion, clockTick, unreadByConversationId]);

  // Live filtered conversations
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredConversations = useMemo(() => {
    if (!normalizedQuery) return enrichedConversations;
    return enrichedConversations.filter((item) => {
      const hay = `${item.displayName} ${item.rawName} ${item.username || ''} ${item.preview}`.toLowerCase();
      return hay.includes(normalizedQuery);
    });
  }, [enrichedConversations, normalizedQuery]);

  const pendingIncoming = useMemo(
    () => incomingRequests.filter((r) => r.status === 'pending'),
    [incomingRequests]
  );

  const visibleOutgoing = useMemo(
    () =>
      outgoingRequests.filter(
        (r) => r.status === 'pending' || r.status === 'declined'
      ),
    [outgoingRequests]
  );

  // Merge real group candidates (conversation partners + followed students, deduplicated)
  const groupCandidates = useMemo<GroupContactCandidate[]>(() => {
    const map = new Map<string, GroupContactCandidate>();
    enrichedConversations.forEach((item) => {
      if (item.partnerUid && item.partnerUid !== currentUid) {
        map.set(item.partnerUid, {
          uid: item.partnerUid,
          displayName: item.displayName,
          username: item.username,
        });
      }
    });
    followingPeople.forEach((p) => {
      if (p.uid && p.uid !== currentUid && !map.has(p.uid)) {
        map.set(p.uid, p);
      }
    });
    return Array.from(map.values());
  }, [enrichedConversations, followingPeople, currentUid]);

  // Sliding springy red dot measurement on tabs
  const tabsWrapRef = useRef<HTMLDivElement | null>(null);
  const chatsTabRef = useRef<HTMLButtonElement | null>(null);
  const reqTabRef = useRef<HTMLButtonElement | null>(null);
  const [dotX, setDotX] = useState(24);

  const measureTabDot = useCallback(() => {
    const activeEl = activeTab === 'chat' ? chatsTabRef.current : reqTabRef.current;
    if (!activeEl) return;
    setDotX(activeEl.offsetLeft + activeEl.offsetWidth / 2);
  }, [activeTab]);

  useLayoutEffect(() => {
    measureTabDot();
  }, [measureTabDot, enrichedConversations.length, pendingIncoming.length]);

  useEffect(() => {
    window.addEventListener('resize', measureTabDot);
    return () => window.removeEventListener('resize', measureTabDot);
  }, [measureTabDot]);

  const openConversation = (item: (typeof enrichedConversations)[number]) => {
    if (item.unread > 0 && currentUid) {
      void clearConversationUnreadCount(item.conv.id, currentUid).catch(() => {});
    }
    setActivePartner({
      uid: item.partnerUid,
      displayName: item.rawName,
      username: item.username,
      avatar: item.avatar,
      equippedAvatar: item.avatar,
      frame: item.frame,
      equippedFrame: item.frame,
      photoURL: item.photoURL,
      role: item.role,
    });
    setActiveConvId(item.conv.id);
  };

  const handleCloseChatRoom = () => {
    setActivePartner(null);
    setActiveConvId(null);
    if (initialConversationId && !onCloseModal) {
      navigate('/dashboard/messages', { replace: true });
    }
  };

  const handleRespondRequest = async (
    req: ChatRequest,
    decision: 'accepted' | 'declined'
  ) => {
    if (!currentUid || respondingReqId) return;
    setRequestActionError(null);
    setRespondingReqId(req.id);
    try {
      const myName =
        profile?.displayName ||
        user?.displayName ||
        (currentUid === SUPER_ADMIN_UID ? SUPER_ADMIN_NAME : 'Student');
      await respondToChatRequest(req.id, currentUid, decision, {
        displayName: myName,
        avatar:
          resolveCosmeticItemId(
            wallet?.equippedAvatar || profile?.equippedAvatar,
            'avatar'
          ) || null,
        frame:
          resolveCosmeticItemId(
            wallet?.equippedFrame || profile?.equippedFrame,
            'frame'
          ) || null,
        role: profile?.role || 'student',
        photoURL: user?.photoURL || null,
      });
      onPermissionChange?.();
      if (decision === 'accepted') {
        showToast('Chat request accepted');
        const liveProf = resolvedProfiles[req.fromUid];
        setActiveTab('chat');
        setActivePartner({
          uid: req.fromUid,
          displayName: liveProf?.displayName || req.fromName || 'Student',
          username: liveProf?.username || null,
          avatar: liveProf?.equippedAvatar || req.fromAvatar || null,
          frame: liveProf?.equippedFrame || req.fromFrame || null,
          photoURL: liveProf?.photoURL || req.fromPhotoURL || null,
          role: liveProf?.role || req.fromRole || undefined,
        });
        setActiveConvId(req.conversationId || null);
      } else {
        showToast('Chat request declined');
      }
    } catch (err: any) {
      const msg = err?.message || 'Could not update request';
      setRequestActionError(msg);
      showToast(msg);
    } finally {
      setRespondingReqId(null);
    }
  };

  const openRealProfile = (uid: string) => {
    if (onCloseModal) onCloseModal();
    navigate(`/profile/${encodeURIComponent(uid)}`);
  };

  return (
    <div data-student-page="messages" className="msg-root">
      <div className={`msg-wrap${activePartner ? ' msg-shifted' : ''}`}>
        {/* Page Title Row */}
        <header className="msg-hd msg-rise" style={{ '--msg-i': 0 } as React.CSSProperties}>
          <div>
            <h1 className="msg-d">Messages</h1>
          </div>
          {onCloseModal && (
            <button
              type="button"
              className="msg-rb msg-hb"
              aria-label="Close messages"
              onClick={onCloseModal}
            >
              <ChatIcon name="x" size={20} />
            </button>
          )}
        </header>

        <p className="msg-sub msg-rise" style={{ '--msg-i': 1 } as React.CSSProperties}>
          Direct conversations and chat requests with fellow students.
        </p>

        {/* Chats / Requests Tabs with springy sliding red dot */}
        <div
          ref={tabsWrapRef}
          className="msg-tbs msg-rise"
          role="tablist"
          style={
            {
              '--msg-i': 2,
              '--msg-dx': `${dotX}px`,
            } as React.CSSProperties
          }
        >
          <button
            ref={chatsTabRef}
            type="button"
            role="tab"
            aria-selected={activeTab === 'chat'}
            className={`msg-tb${activeTab === 'chat' ? ' on' : ''}`}
            onClick={() => setActiveTab('chat')}
          >
            Chats
            <i>{enrichedConversations.length}</i>
          </button>
          <button
            ref={reqTabRef}
            type="button"
            role="tab"
            aria-selected={activeTab === 'requests'}
            className={`msg-tb${activeTab === 'requests' ? ' on' : ''}`}
            onClick={() => setActiveTab('requests')}
          >
            Requests
            <i>
              {!requestsLoading && incomingRequestsError && pendingIncoming.length === 0
                ? '!'
                : pendingIncoming.length}
            </i>
          </button>
        </div>

        {/* Active Tab Pane */}
        <div key={activeTab} className="msg-tab-pane">
          {activeTab === 'chat' ? (
            <>
              {/* Search Pill */}
              <label className="msg-sp">
                <ChatIcon name="search" size={18} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search conversations or students…"
                  aria-label="Search chats"
                />
                {searchQuery && (
                  <button
                    type="button"
                    className="msg-sp-clr"
                    aria-label="Clear search"
                    onClick={() => setSearchQuery('')}
                  >
                    <ChatIcon name="x" size={14} />
                  </button>
                )}
              </label>

              {/* Conversation Rows */}
              {conversationsError && enrichedConversations.length === 0 ? (
                <div className="msg-c msg-emp">
                  <b>Could not load conversations</b>
                  <p>{conversationsError}</p>
                  <button
                    type="button"
                    className="msg-emp-cta"
                    onClick={() => {
                      retryConversations();
                      void refreshRequests();
                    }}
                  >
                    Retry
                  </button>
                </div>
              ) : enrichedConversations.length === 0 ? (
                <div className="msg-c msg-emp">
                  <span className="msg-emp-ic">
                    <ChatIcon name="compass" size={22} />
                  </span>
                  <b>No conversations yet</b>
                  <p>Find fellow students on Boardly to start a direct chat.</p>
                  <button
                    type="button"
                    className="msg-emp-cta"
                    onClick={() => {
                      if (onCloseModal) onCloseModal();
                      navigate('/commons');
                    }}
                  >
                    Find students
                  </button>
                </div>
              ) : filteredConversations.length === 0 ? (
                <div className="msg-c msg-emp">
                  <b>No matches</b>
                  <p>Try a different name.</p>
                </div>
              ) : (
                <section className="msg-c msg-lst" aria-label="Conversations">
                  {filteredConversations.map((item, idx) => (
                    <button
                      key={item.conv.id}
                      type="button"
                      className={`msg-row ${normalizedQuery ? 'msg-row-in' : 'msg-rise'}`}
                      style={
                        !normalizedQuery
                          ? ({ '--msg-i': Math.min(idx + 1, 10) } as React.CSSProperties)
                          : undefined
                      }
                      onClick={() => openConversation(item)}
                    >
                      <span className="msg-pfp" style={{ background: 'transparent', padding: 0 }}>
                        <UserAvatar
                          user={{
                            uid: item.partnerUid,
                            displayName: item.displayName,
                            equippedAvatar: item.avatar,
                            avatarUrl: item.photoURL,
                            frame: item.frame,
                          }}
                          size={46}
                        />
                      </span>

                      <div className={`msg-row-body${item.unread > 0 ? ' unread' : ''}`}>
                        <b className="inline-flex items-center gap-1.5 min-w-0">
                          <span className="truncate">
                            {item.displayName}
                            {item.muted ? ' 🔇' : ''}
                          </span>
                          <UserBadges
                            uid={item.partnerUid}
                            user={item as any}
                            size={14}
                          />
                        </b>
                        <small>{item.preview}</small>
                      </div>

                      {item.timeLabel && <em>{item.timeLabel}</em>}
                      {item.unread > 0 && <i className="msg-ub">{item.unread}</i>}
                    </button>
                  ))}
                </section>
              )}
            </>
          ) : (
            <>
              <div className="msg-h2">Received requests</div>
              {requestActionError && (
                <div
                  className="msg-c"
                  role="alert"
                  style={{
                    marginTop: 8,
                    padding: '10px 14px',
                    color: 'var(--danger, #dc2626)',
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  {requestActionError}
                </div>
              )}
              {requestsLoading && pendingIncoming.length === 0 ? (
                <div className="msg-c msg-emp" style={{ marginTop: 8 }}>
                  <b>Loading chat requests…</b>
                  <p>Checking for incoming message requests.</p>
                </div>
              ) : incomingRequestsError && pendingIncoming.length === 0 ? (
                <div className="msg-c msg-emp" style={{ marginTop: 8 }}>
                  <b>Could not load chat requests</b>
                  <p>{incomingRequestsError}</p>
                  <button
                    type="button"
                    className="msg-emp-cta"
                    onClick={() => retryRequests()}
                  >
                    Retry
                  </button>
                </div>
              ) : pendingIncoming.length === 0 ? (
                <div className="msg-c msg-emp" style={{ marginTop: 8 }}>
                  <span className="msg-emp-ic">
                    <ChatIcon name="inbox" size={22} />
                  </span>
                  <b>No chat requests</b>
                  <p>Incoming message requests from students will appear here.</p>
                </div>
              ) : (
                <section className="msg-c msg-lst" style={{ marginTop: 8 }}>
                  {pendingIncoming.map((req) => {
                    const liveProf = resolvedProfiles[req.fromUid];
                    const name = liveProf?.displayName || req.fromName || 'Student';
                    const photoURL = liveProf?.photoURL || req.fromPhotoURL || null;
                    const busy = respondingReqId === req.id;

                    return (
                      <div key={req.id} className="msg-req-item">
                        <div className="msg-req-top">
                          <button
                            type="button"
                            onClick={() => openRealProfile(req.fromUid)}
                            aria-label={`View ${name}'s profile`}
                          >
                            <span
                              className="msg-pfp"
                              style={{ '--msg-h': getNameHue(name) } as React.CSSProperties}
                            >
                              {photoURL ? (
                                <img src={photoURL} alt={name} />
                              ) : (
                                getNameInitial(name)
                              )}
                            </span>
                          </button>
                          <div>
                            <button
                              type="button"
                              style={{ textAlign: 'left', width: '100%' }}
                              onClick={() => openRealProfile(req.fromUid)}
                            >
                              <b className="inline-flex items-center gap-1.5 min-w-0">
                                <span className="truncate">{name}</span>
                                <UserBadges
                                  uid={req.fromUid}
                                  user={liveProf as any}
                                  size={14}
                                />
                              </b>
                              <small>
                                {liveProf?.username
                                  ? `@${liveProf.username.replace(/^@/, '')}`
                                  : 'Wants to message you'}
                              </small>
                            </button>
                          </div>
                          <em>{formatListTimestamp(req.createdAtMs, req.createdAt)}</em>
                        </div>

                        {req.message && <div className="msg-req-msg">{req.message}</div>}

                        <div className="msg-req-acts">
                          <button
                            type="button"
                            className="msg-req-btn pri"
                            disabled={busy}
                            onClick={() => void handleRespondRequest(req, 'accepted')}
                          >
                            {busy ? 'Working…' : 'Accept'}
                          </button>
                          <button
                            type="button"
                            className="msg-req-btn sec"
                            disabled={busy}
                            onClick={() => void handleRespondRequest(req, 'declined')}
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </section>
              )}

              <div className="msg-h2">Sent requests</div>
              {outgoingRequestsError && visibleOutgoing.length === 0 ? (
                <div className="msg-c msg-emp" style={{ marginTop: 8 }}>
                  <b>Could not load sent requests</b>
                  <p>{outgoingRequestsError}</p>
                  <button
                    type="button"
                    className="msg-emp-cta"
                    onClick={() => retryRequests()}
                  >
                    Retry
                  </button>
                </div>
              ) : visibleOutgoing.length === 0 ? (
                <p className="msg-sub">Nothing sent yet.</p>
              ) : (
                <section className="msg-c msg-lst" style={{ marginTop: 8 }}>
                  {visibleOutgoing.map((req) => {
                    const liveProf = resolvedProfiles[req.toUid];
                    const name = liveProf?.displayName || req.toName || 'Student';
                    const photoURL = liveProf?.photoURL || req.toPhotoURL || null;
                    const isDeclined = req.status === 'declined';

                    return (
                      <div key={req.id} className="msg-req-item">
                        <div className="msg-req-top">
                          <button
                            type="button"
                            onClick={() => openRealProfile(req.toUid)}
                            aria-label={`View ${name}'s profile`}
                          >
                            <span
                              className="msg-pfp"
                              style={{ '--msg-h': getNameHue(name) } as React.CSSProperties}
                            >
                              {photoURL ? (
                                <img src={photoURL} alt={name} />
                              ) : (
                                getNameInitial(name)
                              )}
                            </span>
                          </button>
                          <div>
                            <button
                              type="button"
                              style={{ textAlign: 'left', width: '100%' }}
                              onClick={() => openRealProfile(req.toUid)}
                            >
                              <b className="inline-flex items-center gap-1.5 min-w-0">
                                <span className="truncate">{name}</span>
                                <UserBadges
                                  uid={req.toUid}
                                  user={liveProf as any}
                                  size={14}
                                />
                              </b>
                              <small>
                                {req.message || 'Chat request sent'}
                              </small>
                            </button>
                          </div>
                          <span className={`msg-req-pill${isDeclined ? ' dec' : ''}`}>
                            {isDeclined ? 'Declined' : 'Pending'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </section>
              )}
            </>
          )}
        </div>
      </div>

      {/* Toast — only render when there is an active non-empty message */}
      {toastOn && toastMsg.trim() ? (
        <div className="msg-toast on" role="status" aria-live="polite">
          {toastMsg}
        </div>
      ) : null}

      {/* Full-Screen Slide-In Chat Room (isolated in its own ChatErrorBoundary) */}
      {activePartner && (
        <ChatErrorBoundary
          chatLabel={activePartner.displayName || 'this chat'}
          backLabel="Back to chats"
          onBack={handleCloseChatRoom}
          resetKey={activeConvId || activePartner.uid}
        >
          <ChatRoomView
            partner={activePartner}
            conversationId={activeConvId}
            onBack={handleCloseChatRoom}
            onPermissionChange={onPermissionChange}
            groupCandidates={groupCandidates}
            onNavigateProfile={onCloseModal}
          />
        </ChatErrorBoundary>
      )}
    </div>
  );
};
