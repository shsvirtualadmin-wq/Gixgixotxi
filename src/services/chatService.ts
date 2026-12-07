import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  query,
  orderBy,
  where,
  limit,
  onSnapshot,
  serverTimestamp,
  increment,
} from 'firebase/firestore';
import { db, auth } from '@/lib/firebase';
import { isFollowing } from '@/services/followService';
import { resolveCosmeticItemId } from '@/components/ui/BoardlyAvatar';
import {
  getPublicProfiles,
  getCachedPublicProfile,
  subscribeAllPublicProfiles,
} from '@/services/publicProfileService';
import {
  getNotificationStoreSnapshot,
  extractNotificationActorMeta,
  type AppNotification,
} from '@/services/notificationService';
import { SUPER_ADMIN_UID, SUPER_ADMIN_NAME } from '@/constants/superAdmin';
import type { PlanTier } from '@/lib/planTier';
import {
  DailyChatLimitError,
  getDailyChatQuotaStatus,
  recordDailyChatMessageSent,
} from '@/utils/chatDailyLimit';
import { readSwrCache, writeSwrCache } from '@/lib/swrCache';
import type { ChatMessageMedia } from '@/services/userStickersService';
import { formatChatPreview, type MediaPreviewKind } from '@/utils/chatMediaPreview';

export const CHAT_REQUEST_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24 hours

let useFallbackChatStore = false;

function isPermissionDeniedError(err: any): boolean {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === 'permission-denied' ||
    code === 'firestore/permission-denied' ||
    msg.includes('missing or insufficient permissions') ||
    msg.includes('permission-denied')
  );
}

function enableFallbackChatStore(): void {
  useFallbackChatStore = true;
}

function getConversationsCollection(useFallback = useFallbackChatStore) {
  return useFallback
    ? collection(db, 'crews', 'chat_hub', 'conversations')
    : collection(db, 'conversations');
}

function getConversationDocRef(convId: string, useFallback = useFallbackChatStore) {
  return useFallback
    ? doc(db, 'crews', 'chat_hub', 'conversations', convId)
    : doc(db, 'conversations', convId);
}

function getChatRequestsCollection(useFallback = useFallbackChatStore) {
  return useFallback
    ? collection(db, 'crews', 'chat_hub', 'chatRequests')
    : collection(db, 'chatRequests');
}

function getChatRequestDocRef(reqId: string, useFallback = useFallbackChatStore) {
  return useFallback
    ? doc(db, 'crews', 'chat_hub', 'chatRequests', reqId)
    : doc(db, 'chatRequests', reqId);
}

function getMessagesCollection(convId: string, useFallback = useFallbackChatStore) {
  return useFallback
    ? collection(db, 'crews', 'chat_hub', `messages_${convId}`)
    : collection(db, 'conversations', convId, 'messages');
}

function getMessageDocRef(
  convId: string,
  msgId: string,
  useFallback = useFallbackChatStore
) {
  return useFallback
    ? doc(db, 'crews', 'chat_hub', `messages_${convId}`, msgId)
    : doc(db, 'conversations', convId, 'messages', msgId);
}

async function withChatStoreFallback<T>(
  fn: (useFallback: boolean) => Promise<T>
): Promise<T> {
  try {
    return await fn(false);
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      console.error('[chatService] Firestore permission denied on chat operation:', err);
    }
    throw err;
  }
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  recipientId?: string;
  senderName: string;
  senderAvatar?: string | null;
  senderFrame?: string | null;
  text: string;
  media?: ChatMessageMedia | null;
  replyTo?: { id: string; text: string; senderName?: string; senderIsMe?: boolean } | null;
  reactions?: Record<string, string>;
  read?: boolean;
  readAt?: any;
  createdAt: any;
  createdAtMs?: number;
  /** Client-side optimistic delivery status ('sending' | 'sent' | 'delivered' | 'read' | 'failed') */
  deliveryStatus?: 'sending' | 'sent' | 'delivered' | 'read' | 'failed';
}

export type DirectMessage = ChatMessage;

export interface ConversationParticipant {
  displayName: string;
  avatar?: string | null;
  frame?: string | null;
  photoURL?: string | null;
  role?: string | null;
}

export interface Conversation {
  id: string;
  participants: string[];
  participantDetails: Record<string, ConversationParticipant>;
  status?: 'accepted' | 'pending';
  unreadCounts?: Record<string, number>;
  lastReadAtMs?: Record<string, number>;
  isOfficialChat?: boolean;
  lastMessage?: string;
  lastMessageText?: string;
  lastMessageSenderId?: string;
  lastMessageAt?: any;
  lastMessageAtMs?: number;
  lastSenderId?: string;
  createdAt?: any;
  updatedAt?: any;
}

export type ChatRequestStatus =
  | 'pending'
  | 'accepted'
  | 'declined'
  | 'already_allowed'
  | 'auto_accepted';

export interface ChatRequest {
  id: string;
  fromUid: string;
  toUid: string;
  participants?: string[];
  fromName: string;
  fromAvatar?: string | null;
  fromFrame?: string | null;
  fromPhotoURL?: string | null;
  fromRole?: string | null;
  toName: string;
  toAvatar?: string | null;
  toFrame?: string | null;
  toPhotoURL?: string | null;
  message?: string;
  conversationId?: string;
  status: ChatRequestStatus;
  createdAt: any;
  createdAtMs?: number;
  updatedAt?: any;
  declinedAt?: any;
  declinedAtMs?: number | null;
}

export interface ChatPermissionState {
  canChat: boolean;
  reason: 'mutual_follow' | 'request_accepted' | 'official_account' | 'none';
  isMutualFollow: boolean;
  hasAcceptedRequest?: boolean;
  isOfficialChat?: boolean;
  outgoingRequest: ChatRequest | null;
  incomingRequest: ChatRequest | null;
  cooldownEndsAtMs: number | null;
  isCooldownActive: boolean;
}

async function hasCallerAdminClaim(uid: string): Promise<boolean> {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser || currentUser.uid !== uid) return false;
    const tokenResult = await currentUser.getIdTokenResult();
    return Boolean(
      tokenResult?.claims?.admin === true || tokenResult?.claims?.superAdmin === true
    );
  } catch {
    return false;
  }
}

/**
 * Deterministic ID for a one-to-one conversation between two users (e.g. conv_uidA_uidB).
 */
export function getConversationId(uidA: string, uidB: string): string {
  const sorted = [uidA, uidB].sort();
  return `conv_${sorted[0]}_${sorted[1]}`;
}

/**
 * Deterministic ID for a chat request from `fromUid` to `toUid`.
 */
export function getChatRequestId(fromUid: string, toUid: string): string {
  return `${fromUid}_${toUid}`;
}

function toTimestampMs(val: any, fallbackMs?: number | null): number {
  if (typeof fallbackMs === 'number' && fallbackMs > 0) return fallbackMs;
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val?.toMillis === 'function') return val.toMillis();
  if (typeof val?.seconds === 'number') return val.seconds * 1000;
  return 0;
}

function parseChatRequestDoc(id: string, data: Record<string, any>): ChatRequest {
  return {
    id,
    fromUid: String(data.fromUid || data.sender_id || ''),
    toUid: String(data.toUid || data.receiver_id || ''),
    fromName: String(data.fromName || 'Student'),
    fromAvatar: resolveCosmeticItemId(data.fromAvatar, 'avatar'),
    fromFrame: resolveCosmeticItemId(data.fromFrame, 'frame'),
    fromPhotoURL: null,
    fromRole: data.fromRole || null,
    toName: String(data.toName || 'Student'),
    toAvatar: resolveCosmeticItemId(data.toAvatar, 'avatar'),
    toFrame: resolveCosmeticItemId(data.toFrame, 'frame'),
    toPhotoURL: null,
    message: typeof data.message === 'string' ? data.message : '',
    conversationId: typeof data.conversationId === 'string' ? data.conversationId : '',
    status: (data.status as ChatRequestStatus) || 'pending',
    createdAt: data.createdAt || null,
    createdAtMs: typeof data.createdAtMs === 'number' ? data.createdAtMs : toTimestampMs(data.createdAt),
    updatedAt: data.updatedAt || null,
    declinedAt: data.declinedAt || null,
    declinedAtMs:
      typeof data.declinedAtMs === 'number'
        ? data.declinedAtMs
        : toTimestampMs(data.declinedAt) || null,
  };
}

export function formatChatRequestError(err: any, fallbackMessage: string): string {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').trim();
  const lowerMsg = msg.toLowerCase();
  if (
    code === 'permission-denied' ||
    code === 'firestore/permission-denied' ||
    lowerMsg.includes('missing or insufficient permissions') ||
    lowerMsg.includes('permission-denied')
  ) {
    return 'You do not have permission to send or update this request right now. Please refresh or sign in again.';
  }
  if (code === 'unauthenticated' || lowerMsg.includes('unauthenticated')) {
    return 'Please sign in again to continue.';
  }
  if (
    code === 'unavailable' ||
    code === 'network-request-failed' ||
    lowerMsg.includes('network') ||
    lowerMsg.includes('failed to fetch')
  ) {
    return 'Network error while sending request. Please check your connection and try again.';
  }
  return msg || fallbackMessage;
}

async function findPairChatRequestFallback(
  senderUid: string,
  recipientUid: string,
  direction: 'outgoing' | 'incoming',
  actorUid: string
): Promise<ChatRequest | null> {
  try {
    const field = direction === 'outgoing' ? 'fromUid' : 'toUid';
    const snap = await getDocs(
      query(getChatRequestsCollection(false), where(field, '==', actorUid), limit(30))
    );
    for (const d of snap.docs) {
      const parsed = parseChatRequestDoc(d.id, d.data());
      if (parsed.fromUid === senderUid && parsed.toUid === recipientUid) {
        return parsed;
      }
    }
  } catch {
    // Non-fatal fallback
  }
  return null;
}

/**
 * Checks whether two users can chat freely (mutual follow OR accepted chat request),
 * or if there is a pending/declined chat request between them.
 */
export async function checkChatPermission(
  currentUid: string,
  targetUid: string
): Promise<ChatPermissionState> {
  const cleanCurrent = String(currentUid || '').trim();
  const cleanTarget = String(targetUid || '').trim();
  if (!cleanCurrent || !cleanTarget || cleanCurrent === cleanTarget) {
    return {
      canChat: false,
      reason: 'none',
      isMutualFollow: false,
      outgoingRequest: null,
      incomingRequest: null,
      cooldownEndsAtMs: null,
      isCooldownActive: false,
    };
  }

  const outReqId = getChatRequestId(cleanCurrent, cleanTarget);
  const inReqId = getChatRequestId(cleanTarget, cleanCurrent);
  const convId = getConversationId(cleanCurrent, cleanTarget);

  const [iFollowThem, theyFollowMe, outSnap, inSnap, convSnap, callerIsAdmin] =
    await Promise.all([
      isFollowing(cleanCurrent, cleanTarget).catch(() => false),
      isFollowing(cleanTarget, cleanCurrent).catch(() => false),
      withChatStoreFallback((fb) => getDoc(getChatRequestDocRef(outReqId, fb))).catch(
        () => null
      ),
      withChatStoreFallback((fb) => getDoc(getChatRequestDocRef(inReqId, fb))).catch(
        () => null
      ),
      withChatStoreFallback((fb) => getDoc(getConversationDocRef(convId, fb))).catch(
        () => null
      ),
      hasCallerAdminClaim(cleanCurrent),
    ]);

  const isMutualFollow = Boolean(iFollowThem && theyFollowMe);
  let outgoingRequest =
    outSnap && outSnap.exists() ? parseChatRequestDoc(outSnap.id, outSnap.data()) : null;
  let incomingRequest =
    inSnap && inSnap.exists() ? parseChatRequestDoc(inSnap.id, inSnap.data()) : null;

  // Fallback for legacy auto-ID chatRequests documents if deterministic doc IDs missed
  if (!outgoingRequest || !incomingRequest) {
    const [fallbackOut, fallbackIn] = await Promise.all([
      !outgoingRequest
        ? findPairChatRequestFallback(cleanCurrent, cleanTarget, 'outgoing', cleanCurrent)
        : Promise.resolve(null),
      !incomingRequest
        ? findPairChatRequestFallback(cleanTarget, cleanCurrent, 'incoming', cleanCurrent)
        : Promise.resolve(null),
    ]);
    if (!outgoingRequest && fallbackOut) outgoingRequest = fallbackOut;
    if (!incomingRequest && fallbackIn) incomingRequest = fallbackIn;
  }

  const isRequestAccepted =
    outgoingRequest?.status === 'accepted' ||
    outgoingRequest?.status === 'auto_accepted' ||
    outgoingRequest?.status === 'already_allowed' ||
    incomingRequest?.status === 'accepted' ||
    incomingRequest?.status === 'auto_accepted' ||
    incomingRequest?.status === 'already_allowed';

  const hasExistingConversation = Boolean(
    convSnap &&
      convSnap.exists() &&
      Array.isArray(convSnap.data()?.participants) &&
      convSnap.data()?.participants.includes(cleanCurrent) &&
      convSnap.data()?.participants.includes(cleanTarget)
  );

  let cooldownEndsAtMs: number | null = null;
  let isCooldownActive = false;
  if (outgoingRequest?.status === 'declined') {
    const declinedMs = toTimestampMs(outgoingRequest.declinedAt, outgoingRequest.declinedAtMs);
    if (declinedMs > 0) {
      const expiresAt = declinedMs + CHAT_REQUEST_COOLDOWN_MS;
      if (Date.now() < expiresAt) {
        cooldownEndsAtMs = expiresAt;
        isCooldownActive = true;
      }
    }
  }

  if (isMutualFollow) {
    return {
      canChat: true,
      reason: 'mutual_follow',
      isMutualFollow: true,
      hasAcceptedRequest: false,
      outgoingRequest,
      incomingRequest,
      cooldownEndsAtMs,
      isCooldownActive,
    };
  }

  if (isRequestAccepted || hasExistingConversation || callerIsAdmin) {
    return {
      canChat: true,
      reason: callerIsAdmin ? 'official_account' : 'request_accepted',
      isMutualFollow: false,
      hasAcceptedRequest: true,
      isOfficialChat: Boolean(
        callerIsAdmin || cleanCurrent === SUPER_ADMIN_UID || cleanTarget === SUPER_ADMIN_UID
      ),
      outgoingRequest,
      incomingRequest,
      cooldownEndsAtMs,
      isCooldownActive,
    };
  }

  return {
    canChat: false,
    reason: 'none',
    isMutualFollow: false,
    hasAcceptedRequest: false,
    outgoingRequest,
    incomingRequest,
    cooldownEndsAtMs,
    isCooldownActive,
  };
}

/**
 * Sends a chat request from `fromUid` to `toUid`.
 * Enforces:
 * - No self-requests
 * - Max 1 pending request per pair
 * - 24-hour cooldown after a declined request
 * - Notification to receiver
 */
export async function sendChatRequest(
  fromUid: string,
  toUid: string,
  fromMeta?: ConversationParticipant,
  toMeta?: ConversationParticipant,
  message?: string
): Promise<ChatRequest> {
  const cleanFrom = String(fromUid || '').trim();
  const cleanTo = String(toUid || '').trim();

  if (!cleanFrom || !cleanTo) {
    throw new Error('Both sender and recipient IDs are required.');
  }
  if (cleanFrom.startsWith('guest_')) {
    throw new Error('Please create a free account to send a chat request.');
  }
  if (cleanFrom === cleanTo) {
    throw new Error('You cannot send a chat request to yourself.');
  }
  if (!auth.currentUser || auth.currentUser.uid !== cleanFrom) {
    throw new Error('Please sign in again to send a chat request.');
  }

  const cachedSender = getCachedPublicProfile(cleanFrom);
  const cachedTarget = getCachedPublicProfile(cleanTo);
  const fromName =
    String(fromMeta?.displayName || '').trim() ||
    String(cachedSender?.displayName || '').trim() ||
    String(auth.currentUser?.displayName || '').trim() ||
    'Student';
  const toName =
    String(toMeta?.displayName || '').trim() ||
    String(cachedTarget?.displayName || '').trim() ||
    'Student';

  const perm = await checkChatPermission(cleanFrom, cleanTo);
  if (perm.canChat) {
    const convId = getConversationId(cleanFrom, cleanTo);
    return {
      id: getChatRequestId(cleanFrom, cleanTo),
      fromUid: cleanFrom,
      toUid: cleanTo,
      fromName,
      toName,
      message: message || '',
      conversationId: convId,
      status: 'already_allowed',
      createdAt: null,
      createdAtMs: Date.now(),
    };
  }
  if (perm.outgoingRequest?.status === 'pending') {
    throw new Error('Chat request already sent.');
  }
  if (perm.isCooldownActive) {
    throw new Error('Your previous chat request was declined. You can send another request after 24 hours.');
  }

  // If the other user already sent a pending request to us, auto-accept it!
  if (perm.incomingRequest?.status === 'pending') {
    const accepted = await respondToChatRequest(perm.incomingRequest.id, cleanFrom, 'accepted', fromMeta);
    return {
      ...accepted,
      status: 'auto_accepted',
      conversationId: getConversationId(cleanFrom, cleanTo),
    };
  }

  const reqId = perm.outgoingRequest?.id || getChatRequestId(cleanFrom, cleanTo);
  const nowMs = Date.now();

  const sortedParticipants = [cleanFrom, cleanTo].sort();
  const payload = {
    fromUid: cleanFrom,
    toUid: cleanTo,
    sender_id: cleanFrom,
    receiver_id: cleanTo,
    participants: sortedParticipants,
    fromName,
    fromAvatar: resolveCosmeticItemId(fromMeta?.avatar ?? cachedSender?.equippedAvatar, 'avatar'),
    fromFrame: resolveCosmeticItemId(fromMeta?.frame ?? cachedSender?.equippedFrame, 'frame'),
    fromPhotoURL: null,
    fromRole: fromMeta?.role || cachedSender?.role || 'student',
    toName,
    toAvatar: resolveCosmeticItemId(toMeta?.avatar ?? cachedTarget?.equippedAvatar, 'avatar'),
    toFrame: resolveCosmeticItemId(toMeta?.frame ?? cachedTarget?.equippedFrame, 'frame'),
    toPhotoURL: null,
    message: typeof message === 'string' ? message.trim().slice(0, 500) : '',
    conversationId: getConversationId(cleanFrom, cleanTo),
    status: 'pending' as ChatRequestStatus,
    createdAt: serverTimestamp(),
    createdAtMs: nowMs,
    updatedAt: serverTimestamp(),
    declinedAt: null,
    declinedAtMs: null,
  };

  try {
    await withChatStoreFallback((fb) =>
      setDoc(getChatRequestDocRef(reqId, fb), payload)
    );
  } catch (err: any) {
    throw new Error(formatChatRequestError(err, 'Could not send chat request.'));
  }

  CHAT_PERM_MEMORY_CACHE.delete(`${cleanFrom}_${cleanTo}`);
  CHAT_PERM_MEMORY_CACHE.delete(`${cleanTo}_${cleanFrom}`);

  // Create notification for the receiver
  try {
    const notifRef = doc(collection(db, 'notifications'), `chat_req_${reqId}_${nowMs}`);
    await setDoc(notifRef, {
      userId: cleanTo,
      recipientUid: cleanTo,
      recipientId: cleanTo,
      type: 'chat_request',
      title: `${fromName} sent you a message request`,
      message: `${fromName} wants to chat with you. Open Requests in Messages to accept or decline.`,
      authorId: cleanFrom,
      actorId: cleanFrom,
      senderId: cleanFrom,
      authorName: fromName,
      authorAvatar: fromMeta?.avatar || null,
      authorFrame: fromMeta?.frame || null,
      requestId: reqId,
      conversationId: getConversationId(cleanFrom, cleanTo),
      link: `/dashboard/messages?tab=requests&uid=${encodeURIComponent(cleanFrom)}&requestId=${encodeURIComponent(reqId)}`,
      read: false,
      isRead: false,
      createdAt: serverTimestamp(),
    }).catch((err) => {
      console.warn('[chatService] Failed to create chat_request notification:', err);
    });
  } catch (err) {
    console.warn('[chatService] Non-blocking notification error:', err);
  }

  return parseChatRequestDoc(reqId, payload);
}

/**
 * Receiver accepts or declines an incoming chat request.
 * - Accept: sets status = 'accepted', initializes the conversation, and notifies sender.
 * - Decline: sets status = 'declined' with declinedAt timestamp (enforces 24h cooldown).
 */
export async function respondToChatRequest(
  requestId: string,
  currentUid: string,
  decision: 'accepted' | 'declined',
  responderMeta?: ConversationParticipant
): Promise<ChatRequest> {
  const cleanReqId = String(requestId || '').trim();
  const cleanUid = String(currentUid || '').trim();
  if (!cleanReqId || !cleanUid) {
    throw new Error('Missing request ID or user ID.');
  }
  if (!auth.currentUser || auth.currentUser.uid !== cleanUid) {
    throw new Error('Please sign in again to respond to this chat request.');
  }

  const reqRef = getChatRequestDocRef(cleanReqId, false);
  let snap;
  try {
    snap = await getDoc(reqRef);
  } catch (err: any) {
    throw new Error(formatChatRequestError(err, 'Could not load chat request.'));
  }
  if (!snap.exists()) {
    throw new Error('Chat request not found.');
  }

  const existing = parseChatRequestDoc(snap.id, snap.data());
  if (existing.fromUid === cleanUid && existing.toUid !== cleanUid) {
    throw new Error('You cannot respond to your own chat request.');
  }
  if (existing.toUid !== cleanUid) {
    throw new Error('Only the recipient can respond to this chat request.');
  }
  if (existing.status !== 'pending') {
    return existing;
  }

  const nowMs = Date.now();
  const convId = getConversationId(cleanUid, existing.fromUid);

  if (decision === 'accepted') {
    try {
      await updateDoc(reqRef, {
        status: 'accepted',
        conversationId: convId,
        updatedAt: serverTimestamp(),
        declinedAt: null,
        declinedAtMs: null,
      });
    } catch (err: any) {
      throw new Error(formatChatRequestError(err, 'Could not accept chat request.'));
    }

    CHAT_PERM_MEMORY_CACHE.delete(`${cleanUid}_${existing.fromUid}`);
    CHAT_PERM_MEMORY_CACHE.delete(`${existing.fromUid}_${cleanUid}`);

    // Open / create the conversation for both participants now that request is accepted
    await getOrCreateConversation(
      cleanUid,
      existing.fromUid,
      {
        displayName: responderMeta?.displayName || existing.toName || auth.currentUser?.displayName || 'Student',
        avatar: resolveCosmeticItemId(responderMeta?.avatar ?? existing.toAvatar, 'avatar'),
        frame: resolveCosmeticItemId(responderMeta?.frame ?? existing.toFrame, 'frame'),
        photoURL: null,
      },
      {
        displayName: existing.fromName,
        avatar: resolveCosmeticItemId(existing.fromAvatar, 'avatar'),
        frame: resolveCosmeticItemId(existing.fromFrame, 'frame'),
        photoURL: null,
      }
    ).catch((err) => {
      console.warn('[chatService] Accepted chat request but conversation init returned warning:', err);
    });

    // Notify sender that their chat request was accepted
    try {
      const responderName =
        responderMeta?.displayName || existing.toName || auth.currentUser?.displayName || 'Student';
      const notifRef = doc(collection(db, 'notifications'), `chat_accept_${cleanReqId}_${nowMs}`);
      await setDoc(notifRef, {
        userId: existing.fromUid,
        recipientUid: existing.fromUid,
        recipientId: existing.fromUid,
        type: 'chat_request_accepted',
        title: `${responderName} accepted your message request`,
        message: `You can now chat directly with ${responderName}.`,
        authorId: cleanUid,
        actorId: cleanUid,
        senderId: cleanUid,
        authorName: responderName,
        authorAvatar: responderMeta?.avatar ?? existing.toAvatar ?? null,
        authorFrame: responderMeta?.frame ?? existing.toFrame ?? null,
        requestId: cleanReqId,
        conversationId: convId,
        link: `/dashboard/messages?tab=chat&uid=${encodeURIComponent(cleanUid)}&conversationId=${encodeURIComponent(convId)}`,
        read: false,
        isRead: false,
        createdAt: serverTimestamp(),
      }).catch((err) => {
        console.warn('[chatService] Failed to create chat_request_accepted notification:', err);
      });
    } catch {
      // Non-blocking
    }

    return {
      ...existing,
      status: 'accepted',
      conversationId: convId,
      declinedAt: null,
      declinedAtMs: null,
    };
  } else {
    try {
      await updateDoc(reqRef, {
        status: 'declined',
        updatedAt: serverTimestamp(),
        declinedAt: serverTimestamp(),
        declinedAtMs: nowMs,
      });
    } catch (err: any) {
      throw new Error(formatChatRequestError(err, 'Could not decline chat request.'));
    }

    CHAT_PERM_MEMORY_CACHE.delete(`${cleanUid}_${existing.fromUid}`);
    CHAT_PERM_MEMORY_CACHE.delete(`${existing.fromUid}_${cleanUid}`);

    return {
      ...existing,
      status: 'declined',
      declinedAtMs: nowMs,
    };
  }
}

/**
 * When `currentUid` follows `targetUid` back, auto-accept any pending incoming
 * chat request from `targetUid` -> `currentUid` and unlock/create the conversation.
 */
export async function autoAcceptIncomingChatRequestOnFollowBack(
  currentUid: string,
  targetUid: string,
  responderMeta?: ConversationParticipant
): Promise<boolean> {
  if (!currentUid || !targetUid || currentUid === targetUid) return false;
  if (!auth.currentUser || auth.currentUser.uid !== currentUid) return false;
  const reqId = getChatRequestId(targetUid, currentUid);
  try {
    const snap = await getDoc(getChatRequestDocRef(reqId, false)).catch(() => null);
    if (snap && snap.exists()) {
      const parsed = parseChatRequestDoc(snap.id, snap.data());
      if (parsed.status === 'pending' && parsed.toUid === currentUid) {
        await respondToChatRequest(reqId, currentUid, 'accepted', responderMeta);
        CHAT_PERM_MEMORY_CACHE.delete(`${currentUid}_${targetUid}`);
        CHAT_PERM_MEMORY_CACHE.delete(`${targetUid}_${currentUid}`);
        return true;
      }
    }
    // Even if there was no explicit request doc, invalidate permission cache so mutual follow unlocks chat immediately
    CHAT_PERM_MEMORY_CACHE.delete(`${currentUid}_${targetUid}`);
    CHAT_PERM_MEMORY_CACHE.delete(`${targetUid}_${currentUid}`);
  } catch (err) {
    console.warn('[chatService] autoAcceptIncomingChatRequestOnFollowBack warning:', err);
  }
  return false;
}

const CHAT_CONVS_CACHE_PREFIX = 'chat_convs_v1:';
const CHAT_REQS_CACHE_PREFIX = 'chat_reqs_v1:';
const CHAT_MSGS_CACHE_PREFIX = 'chat_msgs_v1:';

const CHAT_MSGS_MEMORY_CACHE = new Map<string, ChatMessage[]>();
const CHAT_PERM_MEMORY_CACHE = new Map<string, ChatPermissionState>();

export function getCachedUserConversations(uid?: string | null): Conversation[] | null {
  if (!uid || uid.startsWith('guest_')) return null;
  const entry = readSwrCache<Conversation[]>(`${CHAT_CONVS_CACHE_PREFIX}${uid}`);
  return entry?.data || null;
}

export function getCachedIncomingChatRequests(uid?: string | null): ChatRequest[] | null {
  if (!uid || uid.startsWith('guest_')) return null;
  const entry = readSwrCache<ChatRequest[]>(`${CHAT_REQS_CACHE_PREFIX}${uid}`);
  return entry?.data || null;
}

export function getCachedConversationMessages(
  conversationId?: string | null
): ChatMessage[] | null {
  if (!conversationId) return null;
  const mem = CHAT_MSGS_MEMORY_CACHE.get(conversationId);
  if (mem && mem.length > 0) return mem;
  const swr = readSwrCache<ChatMessage[]>(`${CHAT_MSGS_CACHE_PREFIX}${conversationId}`);
  if (swr?.data && Array.isArray(swr.data)) {
    CHAT_MSGS_MEMORY_CACHE.set(conversationId, swr.data);
    return swr.data;
  }
  return null;
}

export function seedConversationMessagesCache(
  conversationId: string,
  messages: ChatMessage[]
): void {
  if (!conversationId) return;
  CHAT_MSGS_MEMORY_CACHE.set(conversationId, messages);
  writeSwrCache(`${CHAT_MSGS_CACHE_PREFIX}${conversationId}`, messages.slice(-30), true);
}

export function getCachedChatPermission(
  currentUid?: string | null,
  targetUid?: string | null
): ChatPermissionState | null {
  if (!currentUid || !targetUid) return null;
  return CHAT_PERM_MEMORY_CACHE.get(`${currentUid}_${targetUid}`) || null;
}

export function seedChatPermissionCache(
  currentUid: string,
  targetUid: string,
  perm: ChatPermissionState
): void {
  if (!currentUid || !targetUid) return;
  CHAT_PERM_MEMORY_CACHE.set(`${currentUid}_${targetUid}`, perm);
}

/**
 * Preloads the user's top conversations and incoming requests in the background
 * on app start / nav load so tapping the Messages icon opens instantaneously.
 */
export async function prefetchUserChats(uid?: string | null): Promise<void> {
  if (!uid || uid.startsWith('guest_')) return;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  try {
    const [convSnap, reqSnap] = await Promise.all([
      withChatStoreFallback((fb) =>
        getDocs(
          query(
            getConversationsCollection(fb),
            where('participants', 'array-contains', uid),
            limit(25)
          )
        )
      ).catch(() => null),
      withChatStoreFallback((fb) =>
        getDocs(
          query(
            getChatRequestsCollection(fb),
            where('toUid', '==', uid),
            where('status', '==', 'pending'),
            limit(25)
          )
        )
      ).catch(() => null),
    ]);

    const uidsToPrefetch = new Set<string>();

    if (convSnap) {
      const convs: Conversation[] = [];
      convSnap.forEach((d) => {
        const data = d.data();
        const lastMsg = data.lastMessage || data.lastMessageText || '';
        const lastSender = data.lastSenderId || data.lastMessageSenderId || '';
        const lastMsgAt = data.lastMessageAt || data.updatedAt || null;
        const lastMsgAtMs =
          typeof data.lastMessageAtMs === 'number'
            ? data.lastMessageAtMs
            : toTimestampMs(lastMsgAt);
        const participants = Array.isArray(data.participants) ? data.participants : [];
        participants.forEach((p: string) => {
          if (p && !p.startsWith('anon_')) uidsToPrefetch.add(p);
        });
        const normalizedUnread: Record<string, number> =
          data.unreadCounts && typeof data.unreadCounts === 'object'
            ? { ...data.unreadCounts }
            : {};
        for (const [k, v] of Object.entries(data)) {
          if (k.startsWith('unreadCounts.')) {
            const targetKey = k.slice('unreadCounts.'.length);
            const num = Number(v);
            if (targetKey && Number.isFinite(num) && num > Number(normalizedUnread[targetKey] || 0)) {
              normalizedUnread[targetKey] = num;
            }
          }
        }
        convs.push({
          id: d.id,
          participants,
          participantDetails: data.participantDetails || {},
          status: data.status || 'accepted',
          unreadCounts: normalizedUnread,
          lastReadAtMs:
            data.lastReadAtMs && typeof data.lastReadAtMs === 'object'
              ? { ...data.lastReadAtMs }
              : {},
          isOfficialChat: Boolean(data.isOfficialChat),
          lastMessage: lastMsg,
          lastMessageText: lastMsg,
          lastMessageSenderId: lastSender,
          lastMessageAt: lastMsgAt,
          lastMessageAtMs: lastMsgAtMs,
          lastSenderId: lastSender,
          createdAt: data.createdAt || null,
          updatedAt: data.updatedAt || null,
        });
      });
      convs.sort(
        (a, b) =>
          toTimestampMs(b.lastMessageAt || b.updatedAt, b.lastMessageAtMs) -
          toTimestampMs(a.lastMessageAt || a.updatedAt, a.lastMessageAtMs)
      );
      writeSwrCache(`${CHAT_CONVS_CACHE_PREFIX}${uid}`, convs, true);
    }

    if (reqSnap) {
      const reqs: ChatRequest[] = [];
      reqSnap.forEach((d) => {
        const parsed = parseChatRequestDoc(d.id, d.data());
        if (parsed.fromUid && !parsed.fromUid.startsWith('anon_')) {
          uidsToPrefetch.add(parsed.fromUid);
        }
        reqs.push(parsed);
      });
      reqs.sort(
        (a, b) =>
          toTimestampMs(b.createdAt, b.createdAtMs) -
          toTimestampMs(a.createdAt, a.createdAtMs)
      );
      writeSwrCache(`${CHAT_REQS_CACHE_PREFIX}${uid}`, reqs, true);
    }

    if (uidsToPrefetch.size > 0) {
      void getPublicProfiles(Array.from(uidsToPrefetch)).catch(() => {});
    }
  } catch {
    // Non-fatal background prefetch
  }
}

/**
 * Subscribes to incoming pending chat requests for `uid`.
 */
export function subscribeIncomingChatRequests(
  uid: string,
  onUpdate: (requests: ChatRequest[]) => void,
  onError?: (err: any) => void
): () => void {
  if (!uid) {
    onUpdate([]);
    return () => {};
  }

  const cachedInitial = getCachedIncomingChatRequests(uid);
  if (cachedInitial) {
    onUpdate(cachedInitial);
  }

  let latestRequests: ChatRequest[] = cachedInitial || [];

  const applyProfileMapToReqs = (
    reqs: ChatRequest[],
    lookup: (id: string) => any
  ): ChatRequest[] =>
    reqs.map((r) => {
      const fromLive = lookup(r.fromUid);
      const toLive = lookup(r.toUid);
      return {
        ...r,
        fromName: fromLive?.displayName || r.fromName,
        fromAvatar:
          resolveCosmeticItemId(
            fromLive?.equippedAvatar || fromLive?.equipped?.avatar || fromLive?.avatar,
            'avatar'
          ) || r.fromAvatar,
        fromFrame:
          resolveCosmeticItemId(
            fromLive?.equippedFrame || fromLive?.equipped?.frame || fromLive?.frame,
            'frame'
          ) || r.fromFrame,
        toName: toLive?.displayName || r.toName,
        toAvatar:
          resolveCosmeticItemId(
            toLive?.equippedAvatar || toLive?.equipped?.avatar || toLive?.avatar,
            'avatar'
          ) || r.toAvatar,
        toFrame:
          resolveCosmeticItemId(
            toLive?.equippedFrame || toLive?.equipped?.frame || toLive?.frame,
            'frame'
          ) || r.toFrame,
      };
    });

  const emitWithLiveProfiles = (reqs: ChatRequest[]) => {
    // 1. Emit immediately using any synchronously cached profiles so UI never waits on network
    const immediate = applyProfileMapToReqs(reqs, (id) => getCachedPublicProfile(id));
    writeSwrCache(`${CHAT_REQS_CACHE_PREFIX}${uid}`, immediate, true);
    onUpdate(immediate);

    const uids = Array.from(
      new Set(
        reqs
          .flatMap((r) => [r.fromUid, r.toUid])
          .filter((id): id is string => Boolean(id && !id.startsWith('anon_')))
      )
    );
    if (uids.length === 0) return;

    // 2. Refresh profiles in background
    getPublicProfiles(uids)
      .then((liveMap) => {
        const enriched = applyProfileMapToReqs(reqs, (id) => liveMap.get(id));
        writeSwrCache(`${CHAT_REQS_CACHE_PREFIX}${uid}`, enriched, true);
        onUpdate(enriched);
      })
      .catch(() => {});
  };

  const unsubs: Array<() => void> = [];
  let isUnsubscribed = false;
  const primaryMap = new Map<string, ChatRequest>();
  const receiverIdMap = new Map<string, ChatRequest>();

  const flushMerged = () => {
    if (isUnsubscribed) return;
    const merged = new Map<string, ChatRequest>();
    for (const [id, req] of receiverIdMap.entries()) merged.set(id, req);
    for (const [id, req] of primaryMap.entries()) merged.set(id, req);
    const items = Array.from(merged.values()).filter((r) => r.status === 'pending');
    items.sort(
      (a, b) =>
        toTimestampMs(b.createdAt, b.createdAtMs) -
        toTimestampMs(a.createdAt, a.createdAtMs)
    );
    latestRequests = items;
    emitWithLiveProfiles(items);
  };

  // Primary subscription: chatRequests where toUid == uid & status == pending
  const qPrimary = query(
    getChatRequestsCollection(false),
    where('toUid', '==', uid),
    where('status', '==', 'pending'),
    limit(25)
  );
  unsubs.push(
    onSnapshot(
      qPrimary,
      (snap) => {
        primaryMap.clear();
        snap.forEach((d) => {
          primaryMap.set(d.id, parseChatRequestDoc(d.id, d.data()));
        });
        flushMerged();
      },
      (err) => {
        if (isUnsubscribed || auth.currentUser?.uid !== uid) {
          return;
        }
        console.error(
          `[chatService] subscribeIncomingChatRequests primary failed for uid=${uid} (code=${err?.code || 'unknown'}):`,
          err
        );
        if (onError) onError(err);
      }
    )
  );

  // Secondary field match: chatRequests where receiver_id == uid & status == pending (handles legacy/alt schema)
  const qReceiverId = query(
    getChatRequestsCollection(false),
    where('receiver_id', '==', uid),
    where('status', '==', 'pending'),
    limit(25)
  );
  unsubs.push(
    onSnapshot(
      qReceiverId,
      (snap) => {
        receiverIdMap.clear();
        snap.forEach((d) => {
          receiverIdMap.set(d.id, parseChatRequestDoc(d.id, d.data()));
        });
        flushMerged();
      },
      () => {
        // Non-fatal if legacy field/index is absent
      }
    )
  );

  const unsubProfiles = subscribeAllPublicProfiles(() => {
    if (latestRequests.length > 0) {
      emitWithLiveProfiles(latestRequests);
    }
  });

  return () => {
    isUnsubscribed = true;
    unsubs.forEach((u) => {
      try {
        u();
      } catch {
        // ignore
      }
    });
    unsubProfiles();
  };
}

/**
 * Subscribes to outgoing (sent) chat requests for `uid` (shows Pending + Declined).
 */
export function subscribeOutgoingChatRequests(
  uid: string,
  onUpdate: (requests: ChatRequest[]) => void,
  onError?: (err: any) => void
): () => void {
  if (!uid || uid.startsWith('guest_')) {
    onUpdate([]);
    return () => {};
  }

  const unsubs: Array<() => void> = [];
  let isUnsubscribed = false;
  const primaryMap = new Map<string, ChatRequest>();
  const senderIdMap = new Map<string, ChatRequest>();

  const flushMerged = () => {
    if (isUnsubscribed) return;
    const merged = new Map<string, ChatRequest>();
    for (const [id, req] of senderIdMap.entries()) merged.set(id, req);
    for (const [id, req] of primaryMap.entries()) merged.set(id, req);
    const list = Array.from(merged.values()).filter(
      (r) => r.status === 'pending' || r.status === 'declined'
    );
    list.sort((a, b) => {
      if (a.status === 'pending' && b.status !== 'pending') return -1;
      if (a.status !== 'pending' && b.status === 'pending') return 1;
      return (
        toTimestampMs(b.createdAt, b.createdAtMs) -
        toTimestampMs(a.createdAt, a.createdAtMs)
      );
    });
    onUpdate(list);
  };

  unsubs.push(
    onSnapshot(
      query(getChatRequestsCollection(false), where('fromUid', '==', uid), limit(25)),
      (snap) => {
        primaryMap.clear();
        snap.forEach((docSnap) => {
          primaryMap.set(docSnap.id, parseChatRequestDoc(docSnap.id, docSnap.data()));
        });
        flushMerged();
      },
      (err) => {
        if (isUnsubscribed || auth.currentUser?.uid !== uid) {
          return;
        }
        console.error(
          `[chatService] subscribeOutgoingChatRequests failed for uid=${uid} (code=${err?.code || 'unknown'}):`,
          err
        );
        if (onError) onError(err);
      }
    )
  );

  // Secondary field match for legacy outgoing requests using sender_id
  unsubs.push(
    onSnapshot(
      query(getChatRequestsCollection(false), where('sender_id', '==', uid), limit(25)),
      (snap) => {
        senderIdMap.clear();
        snap.forEach((docSnap) => {
          senderIdMap.set(docSnap.id, parseChatRequestDoc(docSnap.id, docSnap.data()));
        });
        flushMerged();
      },
      () => {
        // Non-fatal if legacy field is absent
      }
    )
  );

  return () => {
    isUnsubscribed = true;
    unsubs.forEach((u) => {
      try {
        u();
      } catch {
        // ignore
      }
    });
  };
}

/**
 * One-shot fetch of pending incoming chat requests (used on retry and window focus).
 */
export async function fetchIncomingChatRequestsOnce(uid: string): Promise<ChatRequest[]> {
  if (!uid || uid.startsWith('guest_')) return [];
  if (!auth.currentUser || auth.currentUser.uid !== uid) return [];
  const snap = await getDocs(
    query(
      getChatRequestsCollection(false),
      where('toUid', '==', uid),
      where('status', '==', 'pending'),
      limit(30)
    )
  );
  const list: ChatRequest[] = [];
  snap.forEach((docSnap) => {
    list.push(parseChatRequestDoc(docSnap.id, docSnap.data()));
  });
  list.sort(
    (a, b) =>
      toTimestampMs(b.createdAt, b.createdAtMs) -
      toTimestampMs(a.createdAt, a.createdAtMs)
  );
  return list;
}

/**
 * One-shot fetch of outgoing (sent) chat requests (Pending + Declined; used on retry and window focus).
 */
export async function fetchOutgoingChatRequestsOnce(uid: string): Promise<ChatRequest[]> {
  if (!uid || uid.startsWith('guest_')) return [];
  if (!auth.currentUser || auth.currentUser.uid !== uid) return [];
  const snap = await getDocs(
    query(
      getChatRequestsCollection(false),
      where('fromUid', '==', uid),
      limit(30)
    )
  );
  const list: ChatRequest[] = [];
  snap.forEach((docSnap) => {
    const parsed = parseChatRequestDoc(docSnap.id, docSnap.data());
    if (parsed.status === 'pending' || parsed.status === 'declined') {
      list.push(parsed);
    }
  });
  list.sort((a, b) => {
    if (a.status === 'pending' && b.status !== 'pending') return -1;
    if (a.status !== 'pending' && b.status === 'pending') return 1;
    return (
      toTimestampMs(b.createdAt, b.createdAtMs) -
      toTimestampMs(a.createdAt, a.createdAtMs)
    );
  });
  return list;
}

/**
 * Subscribes to existing conversations where `uid` is a participant.
 */
export function subscribeUserConversations(
  uid: string,
  onUpdate: (conversations: Conversation[]) => void,
  onError?: (err: any) => void
): () => void {
  if (!uid) {
    onUpdate([]);
    return () => {};
  }

  const cachedInitial = getCachedUserConversations(uid);
  if (cachedInitial) {
    onUpdate(cachedInitial);
  }

  let latestConvs: Conversation[] = cachedInitial || [];

  const applyProfileMapToConvs = (
    convs: Conversation[],
    lookup: (id: string) => any
  ): Conversation[] =>
    convs.map((c) => {
      const nextDetails: Record<string, ConversationParticipant> = {
        ...(c.participantDetails || {}),
      };
      for (const pUid of c.participants || []) {
        const live = lookup(pUid);
        if (live) {
          const prev = nextDetails[pUid] || { displayName: 'Student' };
          nextDetails[pUid] = {
            ...prev,
            displayName: live.displayName || prev.displayName || 'Student',
            avatar:
              resolveCosmeticItemId(
                live.equippedAvatar || live.equipped?.avatar || live.avatar,
                'avatar'
              ) ||
              prev.avatar ||
              null,
            frame:
              resolveCosmeticItemId(
                live.equippedFrame || live.equipped?.frame || live.frame,
                'frame'
              ) ||
              prev.frame ||
              null,
          };
        }
      }
      return {
        ...c,
        participantDetails: nextDetails,
      };
    });

  const emitConvsWithLiveProfiles = (convs: Conversation[]) => {
    // 1. Emit immediately using cached profiles so chat list renders without waiting for network
    const immediate = applyProfileMapToConvs(convs, (id) => getCachedPublicProfile(id));
    writeSwrCache(`${CHAT_CONVS_CACHE_PREFIX}${uid}`, immediate, true);
    onUpdate(immediate);

    const allUids = Array.from(
      new Set(
        convs
          .flatMap((c) => c.participants || [])
          .filter((id): id is string => Boolean(id && !id.startsWith('anon_')))
      )
    );
    if (allUids.length === 0) return;

    // 2. Enrich profiles in the background
    getPublicProfiles(allUids)
      .then((liveMap) => {
        const enriched = applyProfileMapToConvs(convs, (id) => liveMap.get(id));
        writeSwrCache(`${CHAT_CONVS_CACHE_PREFIX}${uid}`, enriched, true);
        onUpdate(enriched);
      })
      .catch(() => {});
  };

  const unsubs: Array<() => void> = [];
  let isUnsubscribed = false;

  const convBuckets = new Map<string, Map<string, Conversation>>();

  const parseConvDoc = (d: { id: string; data: () => Record<string, any> }): Conversation => {
    const data = d.data();
    const lastMsg = data.lastMessage || data.lastMessageText || '';
    const lastSender = data.lastSenderId || data.lastMessageSenderId || '';
    const lastMsgAt = data.lastMessageAt || data.updatedAt || null;
    const lastMsgAtMs =
      typeof data.lastMessageAtMs === 'number'
        ? data.lastMessageAtMs
        : toTimestampMs(lastMsgAt);

    // Normalize both nested unreadCounts.{uid} and any legacy literal dotted "unreadCounts.{uid}" keys
    const unreadCounts: Record<string, number> =
      data.unreadCounts && typeof data.unreadCounts === 'object'
        ? { ...data.unreadCounts }
        : {};
    for (const [k, v] of Object.entries(data)) {
      if (k.startsWith('unreadCounts.')) {
        const targetUid = k.slice('unreadCounts.'.length);
        const num = Number(v);
        if (targetUid && Number.isFinite(num) && !(targetUid in unreadCounts)) {
          unreadCounts[targetUid] = num;
        }
      }
    }

    const lastReadAtMs: Record<string, number> =
      data.lastReadAtMs && typeof data.lastReadAtMs === 'object'
        ? { ...data.lastReadAtMs }
        : {};
    for (const [k, v] of Object.entries(data)) {
      if (k.startsWith('lastReadAtMs.')) {
        const targetUid = k.slice('lastReadAtMs.'.length);
        const num = Number(v);
        if (targetUid && Number.isFinite(num) && num > Number(lastReadAtMs[targetUid] || 0)) {
          lastReadAtMs[targetUid] = num;
        }
      }
    }

    return {
      id: d.id,
      participants: Array.isArray(data.participants) ? data.participants : [],
      participantDetails: data.participantDetails || {},
      status: data.status || 'accepted',
      unreadCounts,
      lastReadAtMs,
      isOfficialChat: Boolean(data.isOfficialChat),
      lastMessage: lastMsg,
      lastMessageText: lastMsg,
      lastMessageSenderId: lastSender,
      lastMessageAt: lastMsgAt,
      lastMessageAtMs: lastMsgAtMs,
      lastSenderId: lastSender,
      createdAt: data.createdAt || null,
      updatedAt: data.updatedAt || null,
    };
  };

  const flushConversations = () => {
    if (isUnsubscribed) return;
    const merged = new Map<string, Conversation>();
    // Order: fallback -> legacy chats -> email/old-id -> primary uid (primary wins ties)
    const bucketOrder = ['fallback', 'legacy_chats', 'email', 'primary'];
    for (const key of bucketOrder) {
      const bucket = convBuckets.get(key);
      if (!bucket) continue;
      for (const [id, c] of bucket.entries()) {
        const existing = merged.get(id);
        if (!existing || (c.lastMessageAtMs || 0) >= (existing.lastMessageAtMs || 0)) {
          merged.set(id, c);
        }
      }
    }
    const convs = Array.from(merged.values());
    convs.sort(
      (a, b) =>
        toTimestampMs(b.lastMessageAt || b.updatedAt, b.lastMessageAtMs) -
        toTimestampMs(a.lastMessageAt || a.updatedAt, a.lastMessageAtMs)
    );
    latestConvs = convs;
    emitConvsWithLiveProfiles(convs);

    // Reconcile any orphan message notifications so conversations present in notifications always appear in Chats
    void reconcileOrphanMessageNotificationsForUser(uid, convs);
  };

  // 1. Primary: `conversations` where participants contains stored uid
  unsubs.push(
    onSnapshot(
      query(getConversationsCollection(false), where('participants', 'array-contains', uid), limit(30)),
      (snap) => {
        const map = new Map<string, Conversation>();
        snap.forEach((d) => map.set(d.id, parseConvDoc(d)));
        convBuckets.set('primary', map);
        flushConversations();
      },
      (err) => {
        if (isPermissionDeniedError(err)) {
          enableFallbackChatStore();
        } else {
          console.error(
            `[chatService] subscribeUserConversations failed for uid=${uid} (code=${err?.code || 'unknown'}):`,
            err
          );
          if (onError) onError(err);
        }
      }
    )
  );

  // 2. Fallback match by email (in case stored conversation used normalized email as participant ID)
  const normalizedEmail = String(auth.currentUser?.email || '').trim().toLowerCase();
  if (normalizedEmail && normalizedEmail !== uid) {
    unsubs.push(
      onSnapshot(
        query(
          getConversationsCollection(false),
          where('participants', 'array-contains', normalizedEmail),
          limit(20)
        ),
        (snap) => {
          const map = new Map<string, Conversation>();
          snap.forEach((d) => map.set(d.id, parseConvDoc(d)));
          convBuckets.set('email', map);
          flushConversations();
        },
        () => {
          // Non-fatal
        }
      )
    );
  }

  // 3. Legacy `chats` collection match (if older messages used `/chats/{id}`)
  unsubs.push(
    onSnapshot(
      query(collection(db, 'chats'), where('participants', 'array-contains', uid), limit(20)),
      (snap) => {
        const map = new Map<string, Conversation>();
        snap.forEach((d) => map.set(d.id, parseConvDoc(d)));
        convBuckets.set('legacy_chats', map);
        flushConversations();
      },
      () => {
        // Non-fatal
      }
    )
  );

  // 4. Legacy fallback hub (`crews/chat_hub/conversations`) so split-brain never hides conversations
  unsubs.push(
    onSnapshot(
      query(getConversationsCollection(true), where('participants', 'array-contains', uid), limit(25)),
      (snap) => {
        const map = new Map<string, Conversation>();
        snap.forEach((d) => map.set(d.id, parseConvDoc(d)));
        convBuckets.set('fallback', map);
        flushConversations();
      },
      () => {
        // Non-fatal
      }
    )
  );

  const unsubProfiles = subscribeAllPublicProfiles(() => {
    if (latestConvs.length > 0) {
      emitConvsWithLiveProfiles(latestConvs);
    }
  });

  return () => {
    isUnsubscribed = true;
    unsubs.forEach((u) => {
      try {
        u();
      } catch {
        // ignore
      }
    });
    unsubProfiles();
  };
}

const reconciledNotificationIdsByUser = new Map<string, Set<string>>();

/**
 * Finds message notifications for `uid` (e.g. "New message from SHS Virtual Academy", body "Hi")
 * that do not have a matching `conversations/{convId}` document and creates the missing
 * conversation and message document so the chat appears in `/dashboard/messages`.
 */
export async function reconcileOrphanMessageNotificationsForUser(
  uid: string,
  existingConvs?: Conversation[]
): Promise<number> {
  if (!uid || uid.startsWith('guest_')) return 0;

  let processedSet = reconciledNotificationIdsByUser.get(uid);
  if (!processedSet) {
    processedSet = new Set<string>();
    reconciledNotificationIdsByUser.set(uid, processedSet);
  }

  const existingConvIds = new Set<string>((existingConvs || []).map((c) => c.id));
  const candidateNotifs = new Map<string, Record<string, any>>();

  // 1. Collect from in-memory NotificationStore
  try {
    const storeSnap = getNotificationStoreSnapshot(uid);
    for (const n of storeSnap.userNotifications) {
      if (n.id && !processedSet.has(n.id)) {
        candidateNotifs.set(n.id, n as Record<string, any>);
      }
    }
  } catch {
    // Ignore store snapshot read error
  }

  // 2. Also query Firestore `notifications` directly by userId, recipientUid, and recipientId
  const notifFieldQueries = ['userId', 'recipientUid', 'recipientId'].map((field) =>
    getDocs(query(collection(db, 'notifications'), where(field, '==', uid), limit(50))).catch(
      () => null
    )
  );
  const notifSnaps = await Promise.all(notifFieldQueries);
  for (const notifSnap of notifSnaps) {
    if (!notifSnap) continue;
    notifSnap.forEach((d) => {
      if (!processedSet!.has(d.id) && !candidateNotifs.has(d.id)) {
        candidateNotifs.set(d.id, { id: d.id, ...d.data() });
      }
    });
  }

  let backfilledCount = 0;

  for (const [notifId, raw] of candidateNotifs.entries()) {
    processedSet.add(notifId);

    const rawType = String(raw.rawType || raw.type || '').trim().toLowerCase();
    const titleStr = String(raw.title || '').trim();
    const msgStr = String(raw.message || raw.body || '').trim();
    const isMsgNotif =
      rawType === 'new_message' ||
      rawType === 'message' ||
      /^New message from\s+(.+)$/i.test(titleStr);

    if (!isMsgNotif) continue;

    const meta = extractNotificationActorMeta(raw, notifId);
    let senderUid = String(
      raw.senderId || raw.senderUid || raw.authorId || raw.actorId || meta.authorId || ''
    ).trim();
    let senderName = String(
      raw.senderName || raw.authorName || meta.authorName || ''
    ).trim();

    if (!senderName) {
      const m = titleStr.match(/^New message from\s+(.+)$/i);
      if (m && m[1]) senderName = m[1].trim();
    }

    if (
      !senderUid &&
      senderName &&
      (senderName.toLowerCase() === 'shs virtual academy' ||
        senderName.toLowerCase() === SUPER_ADMIN_NAME.toLowerCase())
    ) {
      senderUid = SUPER_ADMIN_UID;
    }

    if (!senderUid || senderUid === uid) continue;

    const convId =
      typeof raw.conversationId === 'string' && raw.conversationId.startsWith('conv_')
        ? raw.conversationId
        : getConversationId(uid, senderUid);

    if (existingConvIds.has(convId)) continue;

    try {
      const convSnap = await withChatStoreFallback((fb) =>
        getDoc(getConversationDocRef(convId, fb))
      );
      if (
        convSnap.exists() &&
        Array.isArray(convSnap.data()?.participants) &&
        convSnap.data()?.participants.includes(uid)
      ) {
        existingConvIds.add(convId);
        continue;
      }

      const sortedParticipants = [uid, senderUid].sort();
      const createdAtMs =
        toTimestampMs(raw.createdAt, raw.createdAtMs) || Date.now();
      const resolvedSenderName =
        senderName ||
        (senderUid === SUPER_ADMIN_UID ? SUPER_ADMIN_NAME : 'Student');
      const isOfficial = senderUid === SUPER_ADMIN_UID;
      const myProfile = getCachedPublicProfile(uid);
      const senderProfile = getCachedPublicProfile(senderUid);
      const messageBody = msgStr || 'Hi';

      // Create the parent conversation document first so security rules see `uid` in `participants`
      await withChatStoreFallback((fb) =>
        setDoc(
          getConversationDocRef(convId, fb),
          {
            id: convId,
            participants: sortedParticipants,
            status: 'accepted',
            isOfficialChat: isOfficial,
            participantDetails: {
              [senderUid]: {
                displayName: senderProfile?.displayName || resolvedSenderName,
                avatar:
                  resolveCosmeticItemId(
                    senderProfile?.equippedAvatar || raw.authorAvatar,
                    'avatar'
                  ) || null,
                frame:
                  resolveCosmeticItemId(
                    senderProfile?.equippedFrame || raw.authorFrame,
                    'frame'
                  ) || null,
                role: isOfficial ? 'admin' : senderProfile?.role || 'student',
                photoURL: null,
              },
              [uid]: {
                displayName:
                  myProfile?.displayName || auth.currentUser?.displayName || 'Student',
                avatar: resolveCosmeticItemId(myProfile?.equippedAvatar, 'avatar') || null,
                frame: resolveCosmeticItemId(myProfile?.equippedFrame, 'frame') || null,
                role: myProfile?.role || 'student',
                photoURL: null,
              },
            },
            lastMessage: messageBody,
            lastMessageText: messageBody,
            lastMessageSenderId: senderUid,
            lastSenderId: senderUid,
            lastMessageAt: raw.createdAt || serverTimestamp(),
            lastMessageAtMs: createdAtMs,
            unreadCounts: {
              [uid]: raw.read ? 0 : 1,
            },
            createdAt: raw.createdAt || serverTimestamp(),
            updatedAt: raw.createdAt || serverTimestamp(),
          },
          { merge: true }
        )
      );

      // Check if messages subcollection already has at least one message; if not, backfill the message from the notification
      const existingMsgsSnap = await withChatStoreFallback((fb) =>
        getDocs(query(getMessagesCollection(convId, fb), limit(1)))
      ).catch(() => null);
      if (!existingMsgsSnap || existingMsgsSnap.empty) {
        await withChatStoreFallback((fb) =>
          setDoc(
            getMessageDocRef(convId, `backfill_${notifId}`, fb),
            {
              conversationId: convId,
              senderId: senderUid,
              recipientId: uid,
              senderName: resolvedSenderName,
              senderAvatar:
                resolveCosmeticItemId(
                  senderProfile?.equippedAvatar || raw.authorAvatar,
                  'avatar'
                ) || null,
              senderFrame:
                resolveCosmeticItemId(
                  senderProfile?.equippedFrame || raw.authorFrame,
                  'frame'
                ) || null,
              text: messageBody,
              createdAt: raw.createdAt || serverTimestamp(),
              createdAtMs,
            },
            { merge: true }
          )
        );
      }

      existingConvIds.add(convId);
      backfilledCount++;
    } catch (err) {
      console.warn(
        `[chatService] Failed to reconcile orphan notification ${notifId} into conversation ${convId}:`,
        err
      );
    }
  }

  return backfilledCount;
}

export const CONVERSATION_READ_EVENT = 'boardly:conversation-read';

/**
 * Marks a conversation as read for `uid`, emitting an optimistic read event
 * and resetting `unreadCounts.{uid}` + `lastReadAtMs.{uid}` in Firestore.
 */
export async function markConversationRead(
  conversationId: string,
  uid: string,
  _partnerUid?: string | null
): Promise<void> {
  if (!conversationId || !uid || uid.startsWith('guest_')) return;
  const readAtMs = Date.now();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(CONVERSATION_READ_EVENT, {
        detail: { conversationId, uid, readAtMs },
      })
    );
  }
  try {
    await withChatStoreFallback((fb) =>
      updateDoc(getConversationDocRef(conversationId, fb), {
        [`unreadCounts.${uid}`]: 0,
        [`lastReadAtMs.${uid}`]: readAtMs,
      })
    );
  } catch {
    // Fallback if parent conversation doc hasn't been created yet
    await withChatStoreFallback((fb) =>
      setDoc(
        getConversationDocRef(conversationId, fb),
        {
          unreadCounts: { [uid]: 0 },
          lastReadAtMs: { [uid]: readAtMs },
        },
        { merge: true }
      )
    ).catch((err) => {
      console.error(
        `[chatService] markConversationRead failed for conversationId=${conversationId}, uid=${uid}:`,
        err
      );
    });
  }

  // Also mark the other person's recent unread messages in this conversation as read (read: true, readAt)
  try {
    const recentMsgs = await withChatStoreFallback((fb) =>
      getDocs(
        query(
          getMessagesCollection(conversationId, fb),
          orderBy('createdAt', 'desc'),
          limit(25)
        )
      )
    ).catch(() => null);
    if (recentMsgs && !recentMsgs.empty) {
      const batch = writeBatch(db);
      let count = 0;
      recentMsgs.forEach((d) => {
        const data = d.data();
        if (data.senderId && data.senderId !== uid && data.read !== true) {
          batch.update(d.ref, { read: true, readAt: serverTimestamp() });
          count++;
        }
      });
      if (count > 0) {
        await batch.commit().catch(() => {});
      }
    }
  } catch {
    // Non-blocking message read-receipt sync
  }

  // Also clear unread `new_message` notifications for this conversation so badge & notifications stay synced
  try {
    const notifSnap = await getDocs(
      query(
        collection(db, 'notifications'),
        where('userId', '==', uid),
        where('conversationId', '==', conversationId),
        limit(20)
      )
    ).catch(() => null);
    if (notifSnap && !notifSnap.empty) {
      const batch = writeBatch(db);
      let count = 0;
      notifSnap.forEach((d) => {
        const data = d.data();
        if (data.read !== true || data.isRead !== true) {
          batch.update(d.ref, { read: true, isRead: true });
          count++;
        }
      });
      if (count > 0) {
        await batch.commit().catch(() => {});
      }
    }
  } catch {
    // Non-blocking notification read sync
  }
}

/**
 * Resets the unread counter on `conversations/{conversationId}` for `uid`.
 */
export async function clearConversationUnreadCount(
  conversationId: string,
  uid: string
): Promise<void> {
  await markConversationRead(conversationId, uid);
}

/**
 * Gets or creates a one-to-one conversation between two users.
 * Requires mutual follow, an accepted chat request, or an official/admin account.
 */
export async function getOrCreateConversation(
  currentUserId: string,
  otherUserId: string,
  currentMeta?: ConversationParticipant | Record<string, ConversationParticipant>,
  otherMeta?: ConversationParticipant
): Promise<string> {
  if (!currentUserId || !otherUserId) {
    throw new Error('Both user IDs are required to open a conversation.');
  }
  if (currentUserId === otherUserId) {
    throw new Error('Cannot create conversation with yourself.');
  }

  let cMeta: ConversationParticipant | undefined;
  let oMeta: ConversationParticipant | undefined = otherMeta;

  if (currentMeta && (currentUserId in currentMeta || otherUserId in currentMeta)) {
    const metaMap = currentMeta as Record<string, ConversationParticipant>;
    cMeta = metaMap[currentUserId];
    oMeta = metaMap[otherUserId];
  } else {
    cMeta = currentMeta as ConversationParticipant | undefined;
  }

  const perm = await checkChatPermission(currentUserId, otherUserId);
  if (!perm.canChat) {
    throw new Error(
      'You can only chat with users when you follow each other or after your chat request is accepted.'
    );
  }

  const sortedParticipants = [currentUserId, otherUserId].sort();
  const convId = getConversationId(currentUserId, otherUserId);
  const isOfficial = Boolean(
    perm.isOfficialChat ||
      currentUserId === SUPER_ADMIN_UID ||
      otherUserId === SUPER_ADMIN_UID
  );

  const snap = await withChatStoreFallback((fb) =>
    getDoc(getConversationDocRef(convId, fb))
  ).catch(() => null);
  if (snap && snap.exists()) {
    const existingData = snap.data() as Conversation;
    const details = {
      ...(existingData.participantDetails || {}),
      ...(cMeta ? { [currentUserId]: cMeta } : {}),
      ...(oMeta ? { [otherUserId]: oMeta } : {}),
    };
    await withChatStoreFallback((fb) =>
      setDoc(
        getConversationDocRef(convId, fb),
        {
          id: convId,
          participants: sortedParticipants,
          status: 'accepted',
          isOfficialChat: isOfficial || Boolean(existingData.isOfficialChat),
          participantDetails: details,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      )
    );
    return convId;
  }

  const cDisplayName =
    cMeta?.displayName ||
    (currentUserId === SUPER_ADMIN_UID
      ? SUPER_ADMIN_NAME
      : auth.currentUser?.displayName || 'Student');
  const oDisplayName =
    oMeta?.displayName ||
    (otherUserId === SUPER_ADMIN_UID ? SUPER_ADMIN_NAME : 'Student');

  const newConv: Record<string, any> = {
    id: convId,
    participants: sortedParticipants,
    status: 'accepted',
    isOfficialChat: isOfficial,
    participantDetails: {
      [currentUserId]: {
        displayName: cDisplayName,
        avatar: resolveCosmeticItemId(cMeta?.avatar, 'avatar'),
        frame: resolveCosmeticItemId(cMeta?.frame, 'frame'),
        role:
          cMeta?.role || (currentUserId === SUPER_ADMIN_UID ? 'admin' : 'student'),
        photoURL: null,
      },
      [otherUserId]: {
        displayName: oDisplayName,
        avatar: resolveCosmeticItemId(oMeta?.avatar, 'avatar'),
        frame: resolveCosmeticItemId(oMeta?.frame, 'frame'),
        role:
          oMeta?.role || (otherUserId === SUPER_ADMIN_UID ? 'admin' : 'student'),
        photoURL: null,
      },
    },
    lastMessage: '',
    lastMessageText: '',
    lastMessageSenderId: currentUserId,
    lastSenderId: currentUserId,
    lastMessageAt: serverTimestamp(),
    lastMessageAtMs: Date.now(),
    unreadCounts: {
      [currentUserId]: 0,
      [otherUserId]: 0,
    },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await withChatStoreFallback((fb) =>
    setDoc(getConversationDocRef(convId, fb), newConv, { merge: true })
  );

  // When an official/admin account initiates a conversation with a student, also ensure an
  // accepted chatRequest record exists so both checkChatPermission and any request lookups succeed.
  if (perm.reason === 'official_account' || currentUserId === SUPER_ADMIN_UID) {
    const reqId = getChatRequestId(currentUserId, otherUserId);
    await withChatStoreFallback((fb) =>
      setDoc(
        getChatRequestDocRef(reqId, fb),
        {
          fromUid: currentUserId,
          toUid: otherUserId,
          sender_id: currentUserId,
          receiver_id: otherUserId,
          participants: sortedParticipants,
          fromName: cDisplayName,
          fromAvatar: resolveCosmeticItemId(cMeta?.avatar, 'avatar'),
          fromFrame: resolveCosmeticItemId(cMeta?.frame, 'frame'),
          fromPhotoURL: null,
          fromRole: 'admin',
          toName: oDisplayName,
          toAvatar: resolveCosmeticItemId(oMeta?.avatar, 'avatar'),
          toFrame: resolveCosmeticItemId(oMeta?.frame, 'frame'),
          toPhotoURL: null,
          message: '',
          conversationId: convId,
          status: 'accepted',
          createdAt: serverTimestamp(),
          createdAtMs: Date.now(),
          updatedAt: serverTimestamp(),
          declinedAt: null,
          declinedAtMs: null,
        },
        { merge: true }
      )
    ).catch(() => {});
  }

  return convId;
}

/**
 * Sends a message in a conversation, guarantees the parent conversation document exists
 * with both `participants` and `participantDetails`, increments recipient unreadCounts,
 * and notifies the recipient.
 */
export async function sendMessage(
  conversationId: string,
  senderId: string,
  arg3: string,
  arg4?: string | ConversationParticipant,
  arg5?: ConversationParticipant | string,
  options?: {
    media?: ChatMessageMedia | null;
    replyTo?: { id: string; text: string; senderName?: string; senderIsMe?: boolean } | null;
    planTier?: PlanTier | string | null;
    isSuperAdmin?: boolean;
  }
): Promise<string> {
  let recipientId: string | undefined;
  let text: string;
  let senderMeta: ConversationParticipant | undefined;

  if (typeof arg4 === 'string') {
    // Called as (conversationId, senderId, recipientId, text, senderMeta, options)
    recipientId = arg3;
    text = arg4;
    senderMeta = arg5 as ConversationParticipant | undefined;
  } else {
    // Called as (conversationId, senderId, text, senderMeta, recipientId)
    text = arg3;
    senderMeta = arg4 as ConversationParticipant | undefined;
    recipientId = typeof arg5 === 'string' ? arg5 : undefined;
  }

  // Fallback extraction of recipientId from conversationId (conv_uid1_uid2) if missing
  if (!recipientId && conversationId.startsWith('conv_')) {
    const parts = conversationId.replace(/^conv_/, '').split('_');
    recipientId = parts.find((p) => p !== senderId);
  }

  const media = options?.media || null;
  const replyTo = options?.replyTo || null;
  const trimmed = text.trim().slice(0, 1000);
  if (!trimmed && !media) {
    throw new Error('Message cannot be empty.');
  }
  if (!conversationId || !senderId) {
    throw new Error('Missing conversation ID or sender ID.');
  }
  if (!recipientId || recipientId === senderId) {
    throw new Error('Valid recipient is required to send a message.');
  }

  const effectiveTier = options?.planTier ?? 'free';
  const chatQuota = getDailyChatQuotaStatus({
    uid: senderId,
    plan: effectiveTier,
  });
  if (chatQuota.limitReached) {
    throw new DailyChatLimitError(chatQuota);
  }

  // Fast-path permission check: use cached permission if already verified, otherwise check in parallel
  const cachedPerm = getCachedChatPermission(senderId, recipientId);
  const perm = cachedPerm?.canChat
    ? cachedPerm
    : await checkChatPermission(senderId, recipientId);
  if (!perm.canChat) {
    throw new Error(
      'Messaging requires mutual follow or an accepted chat request.'
    );
  }
  seedChatPermissionCache(senderId, recipientId, perm);

  const senderName =
    senderMeta?.displayName ||
    (senderId === SUPER_ADMIN_UID
      ? SUPER_ADMIN_NAME
      : auth.currentUser?.displayName || 'Student');
  const senderAvatar = resolveCosmeticItemId(senderMeta?.avatar, 'avatar') || null;
  const senderFrame = resolveCosmeticItemId(senderMeta?.frame, 'frame') || null;
  const senderRole =
    senderMeta?.role || (senderId === SUPER_ADMIN_UID ? 'admin' : 'student');
  const nowMs = Date.now();
  const sortedParticipants = [senderId, recipientId].sort();
  const isOfficial = Boolean(
    perm.isOfficialChat ||
      senderId === SUPER_ADMIN_UID ||
      recipientId === SUPER_ADMIN_UID
  );

  const cachedRecipientProf = getCachedPublicProfile(recipientId);
  const recipientDisplayName =
    cachedRecipientProf?.displayName ||
    (recipientId === SUPER_ADMIN_UID ? SUPER_ADMIN_NAME : 'Student');

  const mergedParticipantDetails: Record<string, ConversationParticipant> = {
    [senderId]: {
      displayName: senderName,
      avatar: senderAvatar || null,
      frame: senderFrame || null,
      role: senderRole,
      photoURL: null,
    },
    [recipientId]: {
      displayName: recipientDisplayName,
      avatar:
        resolveCosmeticItemId(cachedRecipientProf?.equippedAvatar, 'avatar') || null,
      frame:
        resolveCosmeticItemId(cachedRecipientProf?.equippedFrame, 'frame') || null,
      role:
        cachedRecipientProf?.role ||
        (recipientId === SUPER_ADMIN_UID ? 'admin' : 'student'),
      photoURL: null,
    },
  };

  const mediaKind: MediaPreviewKind | null = media
    ? ((media.kind === 'photo' ? 'image' : media.kind) as MediaPreviewKind)
    : null;
  const previewText = formatChatPreview({
    text: trimmed,
    mediaKind,
  });

  // Write parent conversation update (using proper nested maps for unreadCounts & lastReadAtMs!) and message doc in parallel
  const [, docRef] = await Promise.all([
    withChatStoreFallback((fb) =>
      setDoc(
        getConversationDocRef(conversationId, fb),
        {
          id: conversationId,
          participants: sortedParticipants,
          status: 'accepted',
          isOfficialChat: isOfficial,
          participantDetails: mergedParticipantDetails,
          lastMessage: previewText,
          lastMessageText: previewText,
          lastMessageSenderId: senderId,
          lastSenderId: senderId,
          lastMessageAt: serverTimestamp(),
          lastMessageAtMs: nowMs,
          updatedAt: serverTimestamp(),
          unreadCounts: {
            [recipientId]: increment(1),
            [senderId]: 0,
          },
          lastReadAtMs: {
            [senderId]: nowMs,
          },
        },
        { merge: true }
      )
    ),
    withChatStoreFallback((fb) =>
      addDoc(getMessagesCollection(conversationId, fb), {
        conversationId,
        senderId,
        recipientId,
        senderName,
        senderAvatar,
        senderFrame,
        text: trimmed,
        ...(media ? { media } : {}),
        ...(replyTo ? { replyTo } : {}),
        read: false,
        createdAtMs: nowMs,
        createdAt: serverTimestamp(),
      })
    ),
  ]);

  recordDailyChatMessageSent(senderId, effectiveTier, nowMs);

  // Fire-and-forget post-send tasks (official chatRequest + notification) after message ack
  setTimeout(() => {
    if (perm.reason === 'official_account' || senderId === SUPER_ADMIN_UID) {
      const reqId = getChatRequestId(senderId, recipientId);
      void withChatStoreFallback((fb) =>
        setDoc(
          getChatRequestDocRef(reqId, fb),
          {
            fromUid: senderId,
            toUid: recipientId,
            sender_id: senderId,
            receiver_id: recipientId,
            participants: sortedParticipants,
            fromName: senderName,
            fromAvatar: senderAvatar,
            fromFrame: senderFrame,
            fromPhotoURL: null,
            fromRole: 'admin',
            toName: recipientDisplayName,
            toAvatar: mergedParticipantDetails[recipientId]?.avatar || null,
            toFrame: mergedParticipantDetails[recipientId]?.frame || null,
            toPhotoURL: null,
            message: previewText,
            conversationId,
            status: 'accepted',
            createdAt: serverTimestamp(),
            createdAtMs: nowMs,
            updatedAt: serverTimestamp(),
            declinedAt: null,
            declinedAtMs: null,
          },
          { merge: true }
        )
      ).catch(() => {});
    }

    const notifRef = doc(collection(db, 'notifications'));
    void setDoc(notifRef, {
      userId: recipientId,
      recipientUid: recipientId,
      recipientId,
      type: 'new_message',
      title: `New message from ${senderName}`,
      message: previewText.length > 80 ? `${previewText.slice(0, 77)}...` : previewText,
      authorId: senderId,
      actorId: senderId,
      senderId,
      authorName: senderName,
      authorAvatar: senderAvatar,
      authorFrame: senderFrame,
      conversationId,
      link: `/dashboard/messages?tab=chat&uid=${encodeURIComponent(senderId)}&conversationId=${encodeURIComponent(conversationId)}`,
      read: false,
      isRead: false,
      createdAt: serverTimestamp(),
    }).catch(() => {});
  }, 0);

  return docRef.id;
}

export async function deleteDirectMessage(
  conversationId: string,
  messageId: string
): Promise<void> {
  if (!conversationId || !messageId) return;
  await withChatStoreFallback((fb) =>
    deleteDoc(getMessageDocRef(conversationId, messageId, fb))
  );
}

export async function toggleDirectMessageReaction(
  conversationId: string,
  messageId: string,
  uid: string,
  emoji: string,
  currentReactions?: Record<string, string>
): Promise<void> {
  if (!conversationId || !messageId || !uid) return;
  const next = { ...(currentReactions || {}) };
  if (next[uid] === emoji) delete next[uid];
  else next[uid] = emoji;
  await withChatStoreFallback((fb) =>
    updateDoc(getMessageDocRef(conversationId, messageId, fb), {
      reactions: next,
    })
  );
}

export const CHAT_MESSAGES_PAGE_SIZE = 30;

// Enforce strictly ONE active Firestore listener per open conversation
const activeMessageListenerCleanupByConv = new Map<string, () => void>();

/**
 * Loads older messages before `beforeCreatedAtMs` for scroll-up pagination.
 */
export async function loadOlderMessages(
  conversationId: string,
  beforeCreatedAtMs: number,
  pageSize = CHAT_MESSAGES_PAGE_SIZE
): Promise<ChatMessage[]> {
  if (!conversationId || !beforeCreatedAtMs) return [];
  try {
    const snap = await withChatStoreFallback((fb) => {
      const col = getMessagesCollection(conversationId, fb);
      return getDocs(
        query(
          col,
          where('createdAtMs', '<', beforeCreatedAtMs),
          orderBy('createdAtMs', 'desc'),
          limit(pageSize)
        )
      );
    });
    const older: ChatMessage[] = [];
    snap.forEach((d) => {
      const data = d.data();
      older.push({
        id: d.id,
        conversationId,
        senderId: data.senderId || data.senderUid,
        recipientId: data.recipientId || undefined,
        senderName: data.senderName || 'Student',
        senderAvatar: data.senderAvatar || null,
        senderFrame: data.senderFrame || null,
        text: data.text || '',
        media: data.media && typeof data.media === 'object' ? (data.media as ChatMessageMedia) : null,
        replyTo: data.replyTo && typeof data.replyTo === 'object' ? data.replyTo : null,
        reactions:
          data.reactions && typeof data.reactions === 'object'
            ? (data.reactions as Record<string, string>)
            : undefined,
        read: Boolean(data.read),
        readAt: data.readAt || null,
        createdAt: data.createdAt,
        createdAtMs: data.createdAtMs || toTimestampMs(data.createdAt),
        deliveryStatus: data.read ? 'read' : 'sent',
      });
    });
    older.sort(
      (a, b) =>
        toTimestampMs(a.createdAt, a.createdAtMs) -
        toTimestampMs(b.createdAt, b.createdAtMs)
    );
    return older;
  } catch (err) {
    console.error(`[chatService] loadOlderMessages failed for conversationId=${conversationId}:`, err);
    throw err;
  }
}

/**
 * Subscribes to the latest 30 real-time messages in a conversation.
 * Emits cached messages immediately (< 10ms) and enforces a single listener per open chat.
 */
export function subscribeMessages(
  conversationId: string,
  onUpdate: (messages: ChatMessage[]) => void,
  onError?: (err: any) => void
): () => void {
  if (!conversationId) return () => {};

  // Ensure any stale listener on the same conversationId is torn down first
  const prevCleanup = activeMessageListenerCleanupByConv.get(conversationId);
  if (prevCleanup) {
    prevCleanup();
    activeMessageListenerCleanupByConv.delete(conversationId);
  }

  // 1. Emit cached messages synchronously so header + cached bubbles draw in <100ms
  const cachedInitial = getCachedConversationMessages(conversationId);
  if (cachedInitial && cachedInitial.length > 0) {
    onUpdate(cachedInitial);
  }

  let unsubSnap: (() => void) | null = null;
  let isUnsubscribed = false;

  const enrichWithCachedProfiles = (msgs: ChatMessage[]): ChatMessage[] => {
    return msgs.map((m) => {
      const cachedProf = getCachedPublicProfile(m.senderId);
      if (!cachedProf) return m;
      return {
        ...m,
        senderName: cachedProf.displayName || m.senderName || 'Student',
        senderAvatar:
          resolveCosmeticItemId(cachedProf.equippedAvatar, 'avatar') ||
          m.senderAvatar ||
          null,
        senderFrame:
          resolveCosmeticItemId(cachedProf.equippedFrame, 'frame') ||
          m.senderFrame ||
          null,
      };
    });
  };

  const startSubscription = (useFallback: boolean) => {
    if (isUnsubscribed) return;
    const messagesCol = getMessagesCollection(conversationId, useFallback);
    // Limit the query to the latest 30 messages (ordered descending, then sorted ascending for UI)
    const qLatest30 = query(
      messagesCol,
      orderBy('createdAt', 'desc'),
      limit(CHAT_MESSAGES_PAGE_SIZE)
    );

    unsubSnap = onSnapshot(
      qLatest30,
      (snap) => {
        const msgs: ChatMessage[] = [];
        snap.forEach((d) => {
          const data = d.data();
          msgs.push({
            id: d.id,
            conversationId,
            senderId: data.senderId || data.senderUid,
            recipientId: data.recipientId || undefined,
            senderName: data.senderName || 'Student',
            senderAvatar: data.senderAvatar || null,
            senderFrame: data.senderFrame || null,
            text: data.text || '',
            media:
              data.media && typeof data.media === 'object'
                ? (data.media as ChatMessageMedia)
                : null,
            replyTo: data.replyTo && typeof data.replyTo === 'object' ? data.replyTo : null,
            reactions:
              data.reactions && typeof data.reactions === 'object'
                ? (data.reactions as Record<string, string>)
                : undefined,
            read: Boolean(data.read),
            readAt: data.readAt || null,
            createdAt: data.createdAt,
            createdAtMs: data.createdAtMs || toTimestampMs(data.createdAt),
            deliveryStatus: d.metadata.hasPendingWrites
              ? 'sending'
              : data.read
              ? 'read'
              : 'sent',
          });
        });
        msgs.sort(
          (a, b) =>
            toTimestampMs(a.createdAt, a.createdAtMs) -
            toTimestampMs(b.createdAt, b.createdAtMs)
        );
        const fastEnriched = enrichWithCachedProfiles(msgs);
        seedConversationMessagesCache(conversationId, fastEnriched);
        onUpdate(fastEnriched);
      },
      (err) => {
        if (!useFallback && isPermissionDeniedError(err)) {
          enableFallbackChatStore();
          if (unsubSnap) {
            unsubSnap();
            unsubSnap = null;
          }
          startSubscription(true);
          return;
        }
        console.error(
          `[chatService] subscribeMessages failed for conversationId=${conversationId} (code=${err?.code || 'unknown'}):`,
          err
        );
        if (onError) {
          onError(err);
        }
      }
    );
  };

  startSubscription(useFallbackChatStore);

  const cleanup = () => {
    isUnsubscribed = true;
    if (unsubSnap) {
      unsubSnap();
      unsubSnap = null;
    }
    if (activeMessageListenerCleanupByConv.get(conversationId) === cleanup) {
      activeMessageListenerCleanupByConv.delete(conversationId);
    }
  };

  activeMessageListenerCleanupByConv.set(conversationId, cleanup);
  return cleanup;
}
