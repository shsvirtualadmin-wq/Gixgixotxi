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
  getChatSettings,
  subscribeChatSettingsChange,
} from '@/components/chat/v2/chatSettingsStore';
import {
  computeUnifiedUnreadSummary,
  formatUnreadDocumentTitle,
} from '@/utils/unreadMessages';

export interface UnreadMessagesState {
  totalBadgeCount: number;
  unreadChatNotificationsCount: number;
  unreadCrewMessagesCount: number;
  unreadConversationsCount: number;
  incomingRequestsCount: number;
  conversations: Conversation[];
  incomingRequests: ChatRequest[];
  outgoingRequests: ChatRequest[];
  incomingRequestsError: string | null;
  outgoingRequestsError: string | null;
  conversationsError: string | null;
  requestsLoading: boolean;
  unreadBySenderUid: Record<string, number>;
  unreadByConversationId: Record<string, number>;
  refreshRequests: () => Promise<void>;
  retryRequests: () => void;
  retryConversations: () => void;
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
  optimisticConvReadMs: Record<string, number>;
  settingsVersion: number;
}

interface SharedMessagingHub {
  uid: string;
  refCount: number;
  snapshot: SharedMessagingStoreSnapshot;
  listeners: Set<() => void>;
  cleanup: () => void;
  refreshRequests: () => Promise<void>;
  retryRequests: () => void;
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
    optimisticConvReadMs: {},
    settingsVersion: 0,
  };
}

function getOrCreateMessagingHub(uid: string): SharedMessagingHub {
  const existing = activeHubs.get(uid);
  if (existing) {
    existing.refCount += 1;
    return existing;
  }

  let snapshot = createInitialSnapshot(uid);
  const listeners = new Set<() => void>();

  const hub: SharedMessagingHub = {
    uid,
    refCount: 1,
    snapshot,
    listeners,
    refreshRequests: async () => {},
    retryRequests: () => {},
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
    if (cancelled || auth.currentUser?.uid !== uid) return;
    if (unsubInReqs) {
      unsubInReqs();
      unsubInReqs = null;
    }
    if (unsubOutReqs) {
      unsubOutReqs();
      unsubOutReqs = null;
    }

    patchSnapshot({
      incomingRequestsError: null,
      outgoingRequestsError: null,
    });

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
        if (cancelled || auth.currentUser?.uid !== uid) return;
        console.error('[MessagesHub] Firestore error at path "chatRequests" (incoming):', err);
        patchSnapshot({
          incomingRequestsError:
            err?.code === 'permission-denied'
              ? 'Could not load chat requests (permission denied). Tap Retry to try again.'
              : 'Could not load chat requests right now. Tap Retry to try again.',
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
        if (cancelled || auth.currentUser?.uid !== uid) return;
        console.error('[MessagesHub] Firestore error at path "chatRequests" (outgoing):', err);
        patchSnapshot({
          outgoingRequestsError:
            err?.code === 'permission-denied'
              ? 'Could not load sent requests (permission denied). Tap Retry to try again.'
              : 'Could not load sent requests right now. Tap Retry to try again.',
        });
      }
    );
  };

  const ensureAuthReadyForUid = async (): Promise<boolean> => {
    if (cancelled) return false;
    if (!auth.currentUser && typeof auth.authStateReady === 'function') {
      try {
        await auth.authStateReady();
      } catch {
        // ignore
      }
    }
    return !cancelled && auth.currentUser?.uid === uid;
  };

  const startLiveSubscriptions = async () => {
    const ready = await ensureAuthReadyForUid();
    if (!ready) return;
    attachConversationSub();
    attachRequestSubs();
  };

  void startLiveSubscriptions();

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

  let refreshInFlight: Promise<void> | null = null;
  const refreshRequests = async () => {
    if (refreshInFlight) return refreshInFlight;
    refreshInFlight = (async () => {
      try {
        const ready = await ensureAuthReadyForUid();
        if (!ready) return;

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

        if (cancelled || auth.currentUser?.uid !== uid) return;

        const patch: Partial<SharedMessagingStoreSnapshot> = {
          requestsLoading: false,
        };
        if (incoming.ok) {
          patch.incomingRequests = incoming.data;
          patch.incomingRequestsError = null;
        } else {
          patch.incomingRequestsError =
            incoming.err?.code === 'permission-denied'
              ? 'Could not load chat requests (permission denied). Tap Retry to try again.'
              : incoming.err?.message || 'Could not load chat requests.';
        }
        if (outgoing.ok) {
          patch.outgoingRequests = outgoing.data;
          patch.outgoingRequestsError = null;
        } else {
          patch.outgoingRequestsError =
            outgoing.err?.code === 'permission-denied'
              ? 'Could not load sent requests (permission denied). Tap Retry to try again.'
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
    if (!cancelled && auth.currentUser?.uid === uid) {
      void refreshRequests();
    }
  };
  const handleVisibilityChange = () => {
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible' &&
      !cancelled &&
      auth.currentUser?.uid === uid
    ) {
      void refreshRequests();
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(CONVERSATION_READ_EVENT, handleConvReadEvent);
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  hub.refreshRequests = refreshRequests;
  hub.retryRequests = () => {
    void (async () => {
      const ready = await ensureAuthReadyForUid();
      if (!ready) return;
      patchSnapshot({
        requestsLoading: snapshot.incomingRequests.length === 0,
        incomingRequestsError: null,
        outgoingRequestsError: null,
      });
      attachRequestSubs();
      await refreshRequests();
    })();
  };
  hub.retryConversations = () => {
    void startLiveSubscriptions();
  };
  hub.cleanup = () => {
    cancelled = true;
    unsubConvs?.();
    unsubInReqs?.();
    unsubOutReqs?.();
    unsubSettings();
    if (typeof window !== 'undefined') {
      window.removeEventListener(CONVERSATION_READ_EVENT, handleConvReadEvent);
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

    const hub = getOrCreateMessagingHub(uid);
    setSnap(hub.snapshot);

    const onUpdate = () => {
      setSnap(hub.snapshot);
    };
    hub.listeners.add(onUpdate);

    return () => {
      hub.listeners.delete(onUpdate);
      releaseMessagingHub(uid);
    };
  }, [uid]);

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
    return computeUnifiedUnreadSummary({
      currentUid: uid,
      conversations: effectiveConversations,
      incomingRequests: snap.incomingRequests,
      getConversationSettings: (convId) =>
        uid ? getChatSettings(uid, convId) : null,
    });
  }, [uid, effectiveConversations, snap.incomingRequests, snap.settingsVersion]);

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

  const retryRequests = useCallback(() => {
    if (!uid) return;
    const hub = activeHubs.get(uid);
    if (hub) {
      hub.retryRequests();
    }
  }, [uid]);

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
    unreadCrewMessagesCount: 0,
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
    retryRequests,
    retryConversations,
    markConversationNotificationsRead,
  };
}

export function useUnreadMessagesCount(): number {
  const { totalBadgeCount } = useUnreadMessagesState();
  return totalBadgeCount;
}
