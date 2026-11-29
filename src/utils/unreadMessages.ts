import type { ChatRequest, Conversation } from '@/services/chatService';

export interface UnifiedChatSettingsLike {
  blocked?: boolean;
  mutedUntil?: number;
}

export interface UnifiedCrewMessageLike {
  senderId: string;
  createdAtMs: number;
}

export interface UnifiedUnreadInput {
  currentUid: string | null | undefined;
  conversations: Conversation[];
  incomingRequests: ChatRequest[];
  crewId?: string | null;
  crewMuted?: boolean;
  crewMessages?: UnifiedCrewMessageLike[];
  crewLastReadAtMs?: number;
  getConversationSettings?: (conversationId: string) => UnifiedChatSettingsLike | null | undefined;
  nowMs?: number;
}

export interface UnifiedUnreadSummary {
  /** Total unread messages for the current user across direct chats and crew chat (excludes own, blocked, muted). */
  totalUnreadMessages: number;
  /** Unread direct messages count (never total conversation count). */
  unreadDirectMessagesCount: number;
  /** Unread crew messages count (excludes own messages and muted crew chat). */
  unreadCrewMessagesCount: number;
  /** Number of distinct DM conversations with unread > 0. */
  unreadConversationsCount: number;
  /** Number of pending incoming chat requests (from the same shared incomingRequests list). */
  pendingRequestsCount: number;
  /** Per-conversation unread message counts (0 for own last message, read, blocked, or muted). */
  unreadByConversationId: Record<string, number>;
  /** Per-partner-UID unread message counts. */
  unreadBySenderUid: Record<string, number>;
}

function resolveAnyTimestampMs(ts: any, fallbackMs?: number | null): number {
  if (typeof fallbackMs === 'number' && Number.isFinite(fallbackMs) && fallbackMs > 0) {
    return fallbackMs;
  }
  if (!ts) return 0;
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (typeof ts?.toMillis === 'function') return ts.toMillis();
  if (typeof ts?.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

/**
 * Single source of truth for unread message counts across:
 * - Bottom navigation red badge (unread messages ONLY; separate from "Chats N" total count)
 * - Direct message chat list unread dots
 * - Crew group chat unread badge
 * - Browser document.title prefix
 *
 * Excludes:
 * - Current user's own messages
 * - Blocked users/chats
 * - Muted chats (DM and crew)
 * - Conversations whose lastReadAtMs >= lastMessageAtMs
 */
export function computeUnifiedUnreadSummary(
  input: UnifiedUnreadInput
): UnifiedUnreadSummary {
  const uid = String(input.currentUid || '').trim();
  const nowMs = typeof input.nowMs === 'number' ? input.nowMs : Date.now();

  const unreadByConversationId: Record<string, number> = {};
  const unreadBySenderUid: Record<string, number> = {};

  const pendingRequestsCount = Array.isArray(input.incomingRequests)
    ? input.incomingRequests.filter((r) => r && r.status === 'pending').length
    : 0;

  if (!uid || uid.startsWith('guest_')) {
    return {
      totalUnreadMessages: 0,
      unreadDirectMessagesCount: 0,
      unreadCrewMessagesCount: 0,
      unreadConversationsCount: 0,
      pendingRequestsCount: 0,
      unreadByConversationId,
      unreadBySenderUid,
    };
  }

  let unreadDirectMessagesCount = 0;
  let unreadConversationsCount = 0;

  for (const conv of input.conversations || []) {
    if (!conv || !conv.id) continue;

    const settings = input.getConversationSettings
      ? input.getConversationSettings(conv.id)
      : null;

    if (settings?.blocked) {
      unreadByConversationId[conv.id] = 0;
      continue;
    }

    if (typeof settings?.mutedUntil === 'number' && settings.mutedUntil > nowMs) {
      unreadByConversationId[conv.id] = 0;
      continue;
    }

    const lastSenderId = String(
      conv.lastMessageSenderId || conv.lastSenderId || ''
    ).trim();
    if (lastSenderId && lastSenderId === uid) {
      unreadByConversationId[conv.id] = 0;
      continue;
    }

    const lastMessageAtMs = resolveAnyTimestampMs(
      conv.lastMessageAt || conv.updatedAt,
      conv.lastMessageAtMs
    );
    const myLastReadAtMs = resolveAnyTimestampMs(
      conv.lastReadAt?.[uid],
      conv.lastReadAtMs?.[uid]
    );

    if (myLastReadAtMs > 0 && lastMessageAtMs > 0 && myLastReadAtMs >= lastMessageAtMs) {
      unreadByConversationId[conv.id] = 0;
      continue;
    }

    // Read nested unreadCounts[uid] (and tolerate legacy literal dotted key if present on older docs)
    const legacyDottedUnread = (conv as unknown as Record<string, unknown>)[
      `unreadCounts.${uid}`
    ];
    const rawCount =
      typeof conv.unreadCounts?.[uid] === 'number'
        ? conv.unreadCounts[uid]
        : typeof legacyDottedUnread === 'number'
        ? legacyDottedUnread
        : 0;

    const unread = Math.max(0, Math.floor(Number(rawCount) || 0));
    unreadByConversationId[conv.id] = unread;

    if (unread > 0) {
      unreadDirectMessagesCount += unread;
      unreadConversationsCount += 1;
      const otherUid = Array.isArray(conv.participants)
        ? conv.participants.find((p) => p && p !== uid) || ''
        : '';
      if (otherUid) {
        unreadBySenderUid[otherUid] = (unreadBySenderUid[otherUid] || 0) + unread;
      }
    }
  }

  let unreadCrewMessagesCount = 0;
  if (input.crewId && !input.crewMuted && Array.isArray(input.crewMessages)) {
    const myCrewLastRead = Number(input.crewLastReadAtMs || 0);
    for (const msg of input.crewMessages) {
      if (!msg) continue;
      if (msg.senderId === uid) continue;
      if ((msg.createdAtMs || 0) > myCrewLastRead) {
        unreadCrewMessagesCount += 1;
      }
    }
  }

  const totalUnreadMessages = unreadDirectMessagesCount + unreadCrewMessagesCount;

  return {
    totalUnreadMessages,
    unreadDirectMessagesCount,
    unreadCrewMessagesCount,
    unreadConversationsCount,
    pendingRequestsCount,
    unreadByConversationId,
    unreadBySenderUid,
  };
}

/**
 * Formats a browser document title with or without an unread count prefix.
 */
export function formatUnreadDocumentTitle(baseTitle: string, unreadCount: number): string {
  const cleanBase = String(baseTitle || 'Boardly').replace(/^\(\d+\+?\)\s+/, '').trim() || 'Boardly';
  if (!unreadCount || unreadCount <= 0) return cleanBase;
  const label = unreadCount > 99 ? '99+' : String(unreadCount);
  return `(${label}) ${cleanBase}`;
}
