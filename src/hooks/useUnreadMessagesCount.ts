import { useEffect, useState, useMemo, useCallback } from 'react';
import { auth } from '@/lib/firebase';
import { useAuth } from '@/contexts/AuthContext';
import {
  CONVERSATION_READ_EVENT,
  fetchIncomingChatRequestsOnce,
  fetchOutgoingChatRequestsOnce,
  getCachedIncomingChatRequests,
  getCachedUserConversations,
  markConversationRead,
  subscribeIncomingChatRequests,
  subscribeOutgoingChatRequests,
  subscribeUserConversations,
  getConversationId,
  type ChatRequest,
  type Conversation,
} from '@/services/chatService';
import {
  CREW_CHAT_READ_EVENT,
  subscribeCrewMessages,
  subscribeCrewReadStates,
  subscribeUserCrew,
  type BoardlyCrew,
  type CrewChatMessage,
  type CrewReadState,
} from '@/services/boardlyCrewService';
import {
  getChatSettings,
  isChatMuted,
  subscribeChatSettingsChange,
} from '@/components/chat/v2/chatSettingsStore';
import {
  computeUnifiedUnreadSummary,
  formatUnreadDocumentTitle,
} from '@/utils/unreadMessages';

export interface UnreadMessagesState {
  /** Red badge count for bottom nav: UNREAD messages ONLY (DM + crew), excluding own, blocked, and muted. */
  totalBadgeCount: number;
  /** Unread direct messages count (separate from total conversation count). */
  unreadChatNotificationsCount: number;
  /** Unread crew messages count. */
  unreadCrewMessagesCount: number;
  /** Number of distinct unread DM conversations. */
  unreadConversationsCount: number;
  /** Pending incoming chat requests count (from the exact same query as `incomingRequests`). */
  incomingRequestsCount: number;
  /** Shared live conversations list. */
  conversations: Conversation[];
  /** Shared live pending incoming chat requests list. */
  incomingRequests: ChatRequest[];
  /** Shared live outgoing (sent) chat requests list (pending + declined). */
  outgoingRequests: ChatRequest[];
  /** Non-null when loading incoming requests failed (never silently show 0). */
  incomingRequestsError: string | null;
  /** Non-null when loading outgoing requests failed. */
  outgoingRequestsError: string | null;
  /** Non-null when loading conversations failed. */
  conversationsError: string | null;
  /** True during the initial requests load before first snapshot/fetch settles. */
  requestsLoading: boolean;
  /** Per-partner unread message count (0 for own/read/blocked/muted). */
  unreadBySenderUid: Record<string, number>;
  /** Per-conversation unread message count (0 for own/read/blocked/muted). */
  unreadByConversationId: Record<string, number>;
  /** Manually refresh incoming & outgoing chat requests (used on retry & focus). */
  refreshRequests: () => Promise<void>;
  /** Re-attach conversations listener after transient/auth error. */
  retryConversations: () => void;
  /** Mark a conversation and its incoming messages + notifications as read. */
  markConversationNotificationsRead: (
    partnerUid?: string | null,
    conversationId?: string | null
  ) => Promise<void>;
}

interface SharedMessagingStoreSnapshot {
  conversations: Conversation[];
  incomingRequests: ChatRequest[];
  outgoingRequests: ChatRequest[];
  incomingRequestsError: string | null;
  outgoingRequestsError: string | null;
  conversationsError: string | null;
  requestsLoading: boolean;
  crew: BoardlyCrew | null;
  crewMessages: CrewChatMessage[];
  crewReadStates: Record<string, CrewReadState>;
  optimisticConvReadMs: Record<string, number>;
  optimisticCrewReadMs: Record<string, number>;
  settingsVersion: number;
}

interface SharedMessagingHub {
  uid: string;
  email: string;
  refCount: number;
  snapshot: SharedMessagingStoreSnapshot;
  listeners: Set<() => void>;
  cleanup: () => void;
  refreshRequests: () => Promise<void>;
  retryConversations: () => void;
}

const activeHubs = new Map<string, SharedMessagingHub>();

function createInitialSnapshot(uid: string): SharedMessagingStoreSnapshot {
  const cachedConvs = getCachedUserConversations(uid) || [];
  const cachedReqs = getCachedIncomingChatRequests(uid) || [];
  return {
    conversations: cachedConvs,
    incomingRequests: cachedReqs,
    outgoingRequests: [],
    incomingRequestsError: null,
    outgoingRequestsError: null,
    conversationsError: null,
    requestsLoading: cachedReqs.length === 0,
    crew: null,
    crewMessages: [],
    crewReadStates: {},
    optimisticConvReadMs: {},
    optimisticCrewReadMs: {},
    settingsVersion: 0,
  };
}

function getOrCreateMessagingHub(uid: string, email: string): SharedMessagingHub {
  const existing = activeHubs.get(uid);
  if (existing) {
    existing.refCount += 1;
    return existing;
  }

  let snapshot = createInitialSnapshot(uid);
  const listeners = new Set<() => void>();

  // Initialize hub BEFORE any subscribe* call, because SWR-backed subscriptions
  // invoke their callbacks synchronously during setup.
  const hub: SharedMessagingHub = {
    uid,
    email,
    refCount: 1,
    snapshot,
    listeners,
    refreshRequests: async () => {},
    retryConversations: () => {},
    cleanup: () => {},
  };
  activeHubs.set(uid, hub);

  const emit = () => {
    listeners.forEach((fn) => {
      try {
        fn();
      } catch {
        // Ignore subscriber render error
      }
    });
  };

  const patchSnapshot = (patch: Partial<SharedMessagingStoreSnapshot>) => {
    snapshot = { ...snapshot, ...patch };
    hub.snapshot = snapshot;
    emit();
  };

  let unsubCrewMsgs: (() => void) | null = null;
  let unsubCrewRead: (() => void) | null = null;
  let activeCrewId = '';

  const teardownCrewSubs = () => {
    if (unsubCrewMsgs) {
      unsubCrewMsgs();
      unsubCrewMsgs = null;
    }
    if (unsubCrewRead) {
      unsubCrewRead();
      unsubCrewRead = null;
    }
    activeCrewId = '';
  };

  let cancelled = false;
  let unsubConvs: (() => void) | null = null;
  let unsubInReqs: (() => void) | null = null;
  let unsubOutReqs: (() => void) | null = null;

  const attachConversationSub = () => {
    if (cancelled) return;
    if (unsubConvs) {
      unsubConvs();
      unsubConvs = null;
    }
    patchSnapshot({ conversationsError: null });
    unsubConvs = subscribeUserConversations(
      uid,
      (convs) => {
        if (cancelled) return;
        patchSnapshot({ conversations: convs, conversationsError: null });
      },
      (err) => {
        if (cancelled) return;
        console.error('[MessagesHub] Firestore error at path "conversations":', err);
        patchSnapshot({
          conversationsError: 'Could not load conversations right now. Tap Retry to try again.',
        });
      }
    );
  };

  const attachRequestSubs = () => {
    if (cancelled) return;
    if (unsubInReqs) {
      unsubInReqs();
      unsubInReqs = null;
    }
    if (unsubOutReqs) {
      unsubOutReqs();
      unsubOutReqs = null;
    }

    unsubInReqs = subscribeIncomingChatRequests(
      uid,
      (reqs) => {
        if (cancelled) return;
        patchSnapshot({
          incomingRequests: reqs,
          incomingRequestsError: null,
          requestsLoading: false,
        });
      },
      (err) => {
        if (cancelled) return;
        console.error('[MessagesHub] Firestore error at path "chatRequests" (incoming):', err);
        patchSnapshot({
          incomingRequestsError: 'Could not load chat requests right now. Tap Retry to try again.',
          requestsLoading: false,
        });
      }
    );

    unsubOutReqs = subscribeOutgoingChatRequests(
      uid,
      (reqs) => {
        if (cancelled) return;
        patchSnapshot({
          outgoingRequests: reqs,
          outgoingRequestsError: null,
        });
      },
      (err) => {
        if (cancelled) return;
        console.error('[MessagesHub] Firestore error at path "chatRequests" (outgoing):', err);
        patchSnapshot({
          outgoingRequestsError: 'Could not load sent requests right now. Tap Retry to try again.',
        });
      }
    );
  };

  const startLiveSubscriptions = async () => {
    if (!auth.currentUser && typeof auth.authStateReady === 'function') {
      try {
        await auth.authStateReady();
      } catch {
        // ignore
      }
    }
    if (cancelled || auth.currentUser?.uid !== uid) return;
    attachConversationSub();
    attachRequestSubs();
  };

  void startLiveSubscriptions();

  const unsubCrew = subscribeUserCrew(
    uid,
    null,
    (crew) => {
      const nextCrewId = crew?.id || '';
      if (nextCrewId !== activeCrewId) {
        teardownCrewSubs();
        activeCrewId = nextCrewId;
        if (nextCrewId) {
          unsubCrewMsgs = subscribeCrewMessages(nextCrewId, 30, (msgs) => {
            patchSnapshot({ crewMessages: msgs });
          });
          unsubCrewRead = subscribeCrewReadStates(nextCrewId, (states) => {
            patchSnapshot({ crewReadStates: states });
          });
        } else {
          patchSnapshot({ crewMessages: [], crewReadStates: {} });
        }
      }
      patchSnapshot({ crew });
    },
    undefined,
    email
  );

  const unsubSettings = subscribeChatSettingsChange(() => {
    patchSnapshot({ settingsVersion: snapshot.settingsVersion + 1 });
  });

  const handleConvReadEvent = (ev: Event) => {
    const detail = (ev as CustomEvent)?.detail;
    if (!detail || detail.uid !== uid || !detail.conversationId) return;
    const convId = String(detail.conversationId);
    const readAtMs = Number(detail.readAtMs || Date.now());
    patchSnapshot({
      optimisticConvReadMs: {
        ...snapshot.optimisticConvReadMs,
        [convId]: Math.max(snapshot.optimisticConvReadMs[convId] || 0, readAtMs),
      },
    });
  };

  const handleCrewReadEvent = (ev: Event) => {
    const detail = (ev as CustomEvent)?.detail;
    if (!detail || detail.uid !== uid || !detail.crewId) return;
    const crewId = String(detail.crewId);
    const lastReadAtMs = Number(detail.lastReadAtMs || Date.now());
    patchSnapshot({
      optimisticCrewReadMs: {
        ...snapshot.optimisticCrewReadMs,
        [crewId]: Math.max(snapshot.optimisticCrewReadMs[crewId] || 0, lastReadAtMs),
      },
    });
  };

  let refreshInFlight: Promise<void> | null = null;
  const refreshRequests = async () => {
    if (refreshInFlight) return refreshInFlight;
    refreshInFlight = (async () => {
      try {
        const [incoming, outgoing] = await Promise.all([
          fetchIncomingChatRequestsOnce(uid).then(
            (data) => ({ ok: true as const, data }),
            (err) => ({ ok: false as const, err })
          ),
          fetchOutgoingChatRequestsOnce(uid).then(
            (data) => ({ ok: true as const, data }),
            (err) => ({ ok: false as const, err })
          ),
        ]);

        const patch: Partial<SharedMessagingStoreSnapshot> = {
          requestsLoading: false,
        };
        if (incoming.ok) {
          patch.incomingRequests = incoming.data;
          patch.incomingRequestsError = null;
        } else {
          patch.incomingRequestsError =
            incoming.err?.code === 'permission-denied'
              ? 'Could not load chat requests (permission denied).'
              : incoming.err?.message || 'Could not load chat requests.';
        }
        if (outgoing.ok) {
          patch.outgoingRequests = outgoing.data;
          patch.outgoingRequestsError = null;
        } else {
          patch.outgoingRequestsError =
            outgoing.err?.code === 'permission-denied'
              ? 'Could not load sent requests (permission denied).'
              : outgoing.err?.message || 'Could not load sent requests.';
        }
        patchSnapshot(patch);
      } finally {
        refreshInFlight = null;
      }
    })();
    return refreshInFlight;
  };

  const handleWindowFocus = () => {
    void refreshRequests();
  };
  const handleVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      void refreshRequests();
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(CONVERSATION_READ_EVENT, handleConvReadEvent);
    window.addEventListener(CREW_CHAT_READ_EVENT, handleCrewReadEvent);
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  hub.refreshRequests = refreshRequests;
  hub.retryConversations = () => {
    void startLiveSubscriptions();
  };
  hub.cleanup = () => {
    cancelled = true;
    unsubConvs?.();
    unsubInReqs?.();
    unsubOutReqs?.();
    unsubCrew();
    teardownCrewSubs();
    unsubSettings();
    if (typeof window !== 'undefined') {
      window.removeEventListener(CONVERSATION_READ_EVENT, handleConvReadEvent);
      window.removeEventListener(CREW_CHAT_READ_EVENT, handleCrewReadEvent);
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
  };

  return hub;
}

function releaseMessagingHub(uid: string): void {
  const hub = activeHubs.get(uid);
  if (!hub) return;
  hub.refCount -= 1;
  if (hub.refCount <= 0) {
    hub.cleanup();
    activeHubs.delete(uid);
  }
}

let activeTitleSyncCount = 0;

export function useUnreadMessagesState(): UnreadMessagesState {
  const { user, isGuest } = useAuth();
  const uid = user?.uid && !isGuest && !user.uid.startsWith('guest_') ? user.uid : null;
  const email = user?.email || '';

  const [snap, setSnap] = useState<SharedMessagingStoreSnapshot>(() =>
    uid
      ? activeHubs.get(uid)?.snapshot || createInitialSnapshot(uid)
      : createInitialSnapshot('')
  );

  useEffect(() => {
    if (!uid) {
      setSnap(createInitialSnapshot(''));
      return;
    }

    const hub = getOrCreateMessagingHub(uid, email);
    setSnap(hub.snapshot);

    const onUpdate = () => {
      setSnap(hub.snapshot);
    };
    hub.listeners.add(onUpdate);

    return () => {
      hub.listeners.delete(onUpdate);
      releaseMessagingHub(uid);
    };
  }, [uid, email]);

  const effectiveConversations = useMemo(() => {
    if (!uid) return [];
    return snap.conversations.map((conv) => {
      const optReadMs = snap.optimisticConvReadMs[conv.id] || 0;
      if (!optReadMs) return conv;
      const existingReadMs = Number(conv.lastReadAtMs?.[uid] || 0);
      if (optReadMs <= existingReadMs) return conv;
      return {
        ...conv,
        unreadCounts: {
          ...(conv.unreadCounts || {}),
          [uid]: 0,
        },
        lastReadAtMs: {
          ...(conv.lastReadAtMs || {}),
          [uid]: optReadMs,
        },
      };
    });
  }, [uid, snap.conversations, snap.optimisticConvReadMs]);

  const summary = useMemo(() => {
    void snap.settingsVersion;
    const crewId = snap.crew?.id || null;
    const crewLastReadAtMs = crewId && uid
      ? Math.max(
          Number(snap.crewReadStates[uid]?.lastReadAtMs || 0),
          Number(snap.optimisticCrewReadMs[crewId] || 0)
        )
      : 0;
    const crewMuted =
      crewId && uid ? isChatMuted(getChatSettings(uid, `crew_${crewId}`)) : false;

    return computeUnifiedUnreadSummary({
      currentUid: uid,
      conversations: effectiveConversations,
      incomingRequests: snap.incomingRequests,
      crewId,
      crewMuted,
      crewMessages: snap.crewMessages,
      crewLastReadAtMs,
      getConversationSettings: (convId) =>
        uid ? getChatSettings(uid, convId) : null,
    });
  }, [
    uid,
    effectiveConversations,
    snap.incomingRequests,
    snap.crew?.id,
    snap.crewMessages,
    snap.crewReadStates,
    snap.optimisticCrewReadMs,
    snap.settingsVersion,
  ]);

  // Keep browser document.title in sync with the exact same unified unread count
  useEffect(() => {
    if (typeof document === 'undefined') return;
    activeTitleSyncCount += 1;
    const nextTitle = formatUnreadDocumentTitle(
      document.title,
      summary.totalUnreadMessages
    );
    if (document.title !== nextTitle) {
      document.title = nextTitle;
    }
    return () => {
      activeTitleSyncCount = Math.max(0, activeTitleSyncCount - 1);
      if (activeTitleSyncCount === 0 && typeof document !== 'undefined') {
        const cleanTitle = formatUnreadDocumentTitle(document.title, 0);
        if (document.title !== cleanTitle) {
          document.title = cleanTitle;
        }
      }
    };
  }, [summary.totalUnreadMessages]);

  const refreshRequests = useCallback(async () => {
    if (!uid) return;
    const hub = activeHubs.get(uid);
    if (hub) {
      await hub.refreshRequests();
    }
  }, [uid]);

  const markConversationNotificationsRead = useCallback(
    async (partnerUid?: string | null, conversationId?: string | null) => {
      if (!uid) return;
      const effectiveConvId =
        conversationId || (partnerUid ? getConversationId(uid, partnerUid) : null);
      if (!effectiveConvId) return;
      await markConversationRead(effectiveConvId, uid, partnerUid);
    },
    [uid]
  );

  const retryConversations = useCallback(() => {
    if (!uid) return;
    const hub = activeHubs.get(uid);
    if (hub) {
      hub.retryConversations();
    }
  }, [uid]);

  return {
    totalBadgeCount: summary.totalUnreadMessages,
    unreadChatNotificationsCount: summary.unreadDirectMessagesCount,
    unreadCrewMessagesCount: summary.unreadCrewMessagesCount,
    unreadConversationsCount: summary.unreadConversationsCount,
    incomingRequestsCount: summary.pendingRequestsCount,
    conversations: effectiveConversations,
    incomingRequests: snap.incomingRequests,
    outgoingRequests: snap.outgoingRequests,
    incomingRequestsError: snap.incomingRequestsError,
    outgoingRequestsError: snap.outgoingRequestsError,
    conversationsError: snap.conversationsError,
    requestsLoading: snap.requestsLoading,
    unreadBySenderUid: summary.unreadBySenderUid,
    unreadByConversationId: summary.unreadByConversationId,
    refreshRequests,
    retryConversations,
    markConversationNotificationsRead,
  };
}

export function useUnreadMessagesCount(): number {
  const { totalBadgeCount } = useUnreadMessagesState();
  return totalBadgeCount;
}
