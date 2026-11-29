import type { Conversation, ChatRequest } from '@/services/chatService';
import type { CrewChatMessage } from '@/services/boardlyCrewService';
import { isChatMuted, type ChatUserSettings } from '@/components/chat/v2/chatSettingsStore';

export interface UnifiedUnreadSummaryInput {
  currentUid: string | null;
  conversations: Conversation[];
  incomingRequests: ChatRequest[];
  crewId?: string | null;
  crewMuted?: boolean;
  crewMessages?: CrewChatMessage[];
  crewLastReadAtMs?: number;
  getConversationSettings?: (conversationId: string) => ChatUserSettings | null;
}

export interface UnifiedUnreadSummary {
  /** Total unread messages (DM + crew), excluding own, blocked, and muted chats. */
  totalUnreadMessages: number;
  /** Unread direct messages count. */
  unreadDirectMessagesCount: number;
  /** Unread crew messages count. */
  unreadCrewMessagesCount: number;
  /** Number of distinct DM conversations with >= 1 unread message. */
  unreadConversationsCount: number;
  /** Pending incoming chat requests count (kept separate from unread messages). */
  pendingRequestsCount: number;
  /** Per-partner unread message count. */
  unreadBySenderUid: Record<string, number>;
  /** Per-conversation unread message count. */
  unreadByConversationId: Record<string, number>;
}

function toMs(rawMs?: number, rawTs?: any): number {
  if (typeof rawMs === 'number' && Number.isFinite(rawMs) && rawMs > 0) return rawMs;
  if (!rawTs) return 0;
  if (typeof rawTs === 'number' && Number.isFinite(rawTs)) return rawTs;
  if (typeof rawTs?.toMillis === 'function') {
    try {
      return Number(rawTs.toMillis()) || 0;
    } catch {
      return 0;
    }
  }
  if (typeof rawTs?.seconds === 'number') return rawTs.seconds * 1000;
  return 0;
}

/**
 * Single source of truth for unread message counts across bottom nav badge,
 * chat list dots, crew chat dots, and browser tab title.
 */
export function computeUnifiedUnreadSummary(
  input: UnifiedUnreadSummaryInput
): UnifiedUnreadSummary {
  const {
    currentUid,
    conversations,
    incomingRequests,
    crewId,
    crewMuted = false,
    crewMessages = [],
    crewLastReadAtMs = 0,
    getConversationSettings,
  } = input;

  const unreadBySenderUid: Record<string, number> = {};
  const unreadByConversationId: Record<string, number> = {};

  if (!currentUid) {
    return {
      totalUnreadMessages: 0,
      unreadDirectMessagesCount: 0,
      unreadCrewMessagesCount: 0,
      unreadConversationsCount: 0,
      pendingRequestsCount: 0,
      unreadBySenderUid,
      unreadByConversationId,
    };
  }

  let unreadDirectMessagesCount = 0;
  let unreadConversationsCount = 0;

  for (const conv of conversations || []) {
    if (!conv || !conv.id) continue;

    const settings = getConversationSettings ? getConversationSettings(conv.id) : null;
    if (settings?.blocked || (settings && isChatMuted(settings))) {
      unreadByConversationId[conv.id] = 0;
      continue;
    }

    const lastSender = String(conv.lastMessageSenderId || conv.lastSenderId || '').trim();
    if (lastSender && lastSender === currentUid) {
      unreadByConversationId[conv.id] = 0;
      continue;
    }

    const lastMsgMs = toMs(conv.lastMessageAtMs, conv.lastMessageAt);
    const myLastReadMs = Number(conv.lastReadAtMs?.[currentUid] || 0);
    const rawCount = Math.max(0, Number(conv.unreadCounts?.[currentUid] || 0));

    let count = rawCount;
    if (myLastReadMs > 0 && lastMsgMs > 0 && myLastReadMs >= lastMsgMs) {
      count = 0;
    }

    unreadByConversationId[conv.id] = count;

    if (count > 0) {
      unreadDirectMessagesCount += count;
      unreadConversationsCount += 1;
      const partnerUid = (conv.participants || []).find((p) => p && p !== currentUid);
      if (partnerUid) {
        unreadBySenderUid[partnerUid] = (unreadBySenderUid[partnerUid] || 0) + count;
      }
    }
  }

  let unreadCrewMessagesCount = 0;
  if (crewId && !crewMuted && Array.isArray(crewMessages) && crewMessages.length > 0) {
    for (const msg of crewMessages) {
      if (!msg || !msg.senderId || msg.senderId === currentUid) continue;
      const msgMs = Number(msg.createdAtMs || 0);
      if (msgMs > crewLastReadAtMs) {
        unreadCrewMessagesCount += 1;
      }
    }
  }

  const pendingRequestsCount = (incomingRequests || []).filter(
    (req) => req && req.status === 'pending' && req.toUid === currentUid
  ).length;

  return {
    totalUnreadMessages: unreadDirectMessagesCount + unreadCrewMessagesCount,
    unreadDirectMessagesCount,
    unreadCrewMessagesCount,
    unreadConversationsCount,
    pendingRequestsCount,
    unreadBySenderUid,
    unreadByConversationId,
  };
}

/**
 * Formats document.title with an optional "(N) " prefix for unread messages,
 * stripping any prior unread count prefix cleanly.
 */
export function formatUnreadDocumentTitle(currentTitle: string, unreadCount: number): string {
  const baseTitle = String(currentTitle || 'Boardly').replace(/^\(\d+\+?\)\s+/, '').trim() || 'Boardly';
  if (!Number.isFinite(unreadCount) || unreadCount <= 0) {
    return baseTitle;
  }
  const badge = unreadCount > 99 ? '99+' : String(Math.floor(unreadCount));
  return `(${badge}) ${baseTitle}`;
}
