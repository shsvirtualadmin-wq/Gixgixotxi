import {
  collection,
  doc,
  addDoc,
  getDocs,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  serverTimestamp,
  writeBatch,
  onSnapshot,
  type DocumentSnapshot,
  type Timestamp,
} from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import {
  SUPER_ADMIN_EMAIL,
  SUPER_ADMIN_EMAIL_SUPPORT,
  SUPER_ADMIN_UID,
  SUPER_ADMIN_NAME,
} from '@/constants/superAdmin';
import { DEFAULT_WELCOME_ANNOUNCEMENT, BOARDLY_BOT_ACCOUNTS } from '@/config/botsConfig';
import { resolveCosmeticItemId } from '@/components/ui/BoardlyAvatar';
import {
  deduplicateNotifications,
  resolveNotificationDisplayCategory,
} from '@/utils/notificationGrouping';

export type NotificationType =
  | 'following_post'
  | 'new_follower'
  | 'follow'
  | 'following'
  | 'comment'
  | 'reply'
  | 'like'
  | 'post_like'
  | 'announcement'
  | 'reward'
  | 'crew'
  | 'system';

export const WELCOME_ANNOUNCEMENT_ID = DEFAULT_WELCOME_ANNOUNCEMENT.id;

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  createdAt: Timestamp | Date | number | string | null;
  read: boolean;
  isPinned?: boolean;
  link?: string | null;
  // Specific to following / follower notifications:
  authorId?: string;
  authorName?: string;
  authorAvatar?: string | null;
  authorFrame?: string | null;
  actorId?: string;
  followerId?: string;
  postId?: string;
  postType?: string;
  postSlug?: string;
  commentId?: string;
  // Specific to announcements:
  isAnnouncement?: boolean;
  announcementId?: string;
  publishedBy?: string;
  // Specific to messages & chat requests:
  rawType?: string;
  conversationId?: string;
  requestId?: string;
  senderId?: string;
}

export type AnnouncementTargetAudience = 'all' | 'free' | 'pro' | 'plus' | 'max';

export interface AnnouncementItem {
  id: string;
  title: string;
  message: string;
  isPinned?: boolean;
  targetAudience?: AnnouncementTargetAudience;
  authorId: string;
  authorEmail: string;
  authorName: string;
  createdAt: Timestamp | Date | number | null;
}

export interface NotificationStoreSnapshot {
  userId: string;
  notifications: AppNotification[];
  userNotifications: AppNotification[];
  announcements: AnnouncementItem[];
  readAnnouncementIds: Set<string>;
  followingIds: Set<string>;
  followingLoaded: boolean;
  unreadCount: number;
  loading: boolean;
  initialized: boolean;
}

interface InternalStoreState {
  userId: string;
  d1Notifications: Map<string, AppNotification>;
  firestoreNotifications: Map<string, AppNotification>;
  optimisticReadIds: Set<string>;
  announcements: AnnouncementItem[];
  readAnnouncementIds: Set<string>;
  followingIds: Set<string>;
  followingLoaded: boolean;
  loading: boolean;
  initialized: boolean;
}

let activeStore: InternalStoreState = {
  userId: '',
  d1Notifications: new Map(),
  firestoreNotifications: new Map(),
  optimisticReadIds: new Set(),
  announcements: [],
  readAnnouncementIds: new Set(),
  followingIds: new Set(),
  followingLoaded: false,
  loading: false,
  initialized: false,
};

let activeFirestoreUnsub: (() => void) | null = null;
let activePollTimer: ReturnType<typeof setInterval> | null = null;
let syncInFlight: { store: InternalStoreState; promise: Promise<void> } | null = null;

const storeSubscribers = new Set<{ userId: string; notify: (snapshot: NotificationStoreSnapshot) => void }>();
const unreadRefreshSubscribers = new Set<() => void>();
const cleanedDuplicateIds = new Set<string>();
const cleanedUnfollowedNotifIds = new Set<string>();
const cleanedUnfollowedUsersSession = new Set<string>();
const dedupIdAliases = new Map<string, Set<string>>();

function getLocalReadIdsKey(userId: string): string {
  return `boardly_read_notifs_v2_${userId}`;
}

function loadLocalReadIds(userId: string): Set<string> {
  if (!userId || typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(getLocalReadIdsKey(userId));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.map(String).filter(Boolean));
    }
  } catch {
    // Ignore storage error
  }
  return new Set();
}

function saveLocalReadIds(userId: string, ids: Iterable<string>): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    const arr = Array.from(new Set(ids)).slice(-500);
    window.localStorage.setItem(getLocalReadIdsKey(userId), JSON.stringify(arr));
  } catch {
    // Ignore storage error
  }
}

export function toMillis(
  val:
    | Timestamp
    | Date
    | number
    | string
    | { seconds?: number; nanoseconds?: number; _seconds?: number }
    | null
    | undefined
): number {
  if (val === null || val === undefined) return 0;
  if (typeof val === 'number') {
    if (!Number.isFinite(val) || val <= 0) return 0;
    return val < 1e11 ? Math.floor(val * 1000) : val;
  }
  if (val instanceof Date) {
    const ms = val.getTime();
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return 0;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const n = Number(trimmed);
      if (!Number.isFinite(n) || n <= 0) return 0;
      return n < 1e11 ? Math.floor(n * 1000) : n;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  if (typeof (val as Timestamp).toMillis === 'function') {
    try {
      const ms = (val as Timestamp).toMillis();
      return Number.isFinite(ms) && ms > 0 ? ms : 0;
    } catch {
      return 0;
    }
  }
  if (typeof (val as any).seconds === 'number' && Number.isFinite((val as any).seconds)) {
    return Math.floor((val as any).seconds * 1000);
  }
  if (typeof (val as any)._seconds === 'number' && Number.isFinite((val as any)._seconds)) {
    return Math.floor((val as any)._seconds * 1000);
  }
  return 0;
}

/**
 * Cleans up "Congratulations undefined!", null, or [object Object] template bugs in stored notifications.
 */
export function sanitizeNotificationText(rawText: unknown, fallbackName?: string | null): string {
  if (rawText === null || rawText === undefined) return '';
  let text = String(rawText).trim();
  if (!text) return '';

  const cleanFallback =
    fallbackName &&
    String(fallbackName).trim() &&
    !/^(undefined|null|\[object Object\])$/i.test(String(fallbackName).trim())
      ? String(fallbackName).trim()
      : '';

  text = text.replace(
    /Congratulations\s+(?:undefined|null|\[object Object\])\s*!/gi,
    cleanFallback ? `Congratulations ${cleanFallback}!` : 'Congratulations!'
  );
  text = text.replace(
    /Congratulations\s+(?:undefined|null|\[object Object\])\b/gi,
    cleanFallback ? `Congratulations ${cleanFallback}` : 'Congratulations'
  );
  text = text.replace(
    /^(?:undefined|null|\[object Object\])\s+started following you/i,
    `${cleanFallback || 'A student'} started following you`
  );
  text = text.replace(
    /^(?:undefined|null|\[object Object\])\s+posted:/i,
    cleanFallback ? `${cleanFallback} posted:` : 'New post:'
  );
  text = text.replace(
    /represent\s+(?:undefined|null|\[object Object\])/gi,
    'represent your institution'
  );
  text = text.replace(/\(\s*#(?:undefined|null|\[object Object\])\s*\)/gi, '');
  text = text.replace(/\s+\[object Object\]/g, '');
  return text.trim();
}

export function extractNotificationActorMeta(
  raw: Record<string, any>,
  docId?: string
): {
  authorId?: string;
  actorId?: string;
  followerId?: string;
  authorName?: string;
  authorAvatar?: string | null;
  authorFrame?: string | null;
  postId?: string;
} {
  const idStr = String(docId || raw.id || '').trim();

  let extractedFollowUid = '';
  if (idStr.startsWith('follow_')) {
    const parts = idStr.split('_');
    if (parts.length >= 3 && parts[1]) {
      extractedFollowUid = parts[1];
    }
  }

  let extractedPostId = raw.postId || raw.post_id || undefined;
  if (!extractedPostId && idStr.startsWith('post_') && idStr.includes('_follower_')) {
    const mid = idStr.slice('post_'.length, idStr.lastIndexOf('_follower_'));
    if (mid) extractedPostId = mid;
  }

  let rawName =
    raw.authorName ||
    raw.author_name ||
    raw.followerName ||
    raw.actorName ||
    raw.senderName ||
    undefined;

  const titleStr = String(raw.title || '').trim();
  if (!rawName && titleStr) {
    const postMatch = titleStr.match(/^(.+?)\s+posted:\s*/i);
    const followMatch = titleStr.match(/^(.+?)\s+started following you/i);
    const newMsgMatch = titleStr.match(/^New message from\s+(.+)$/i);
    const msgReqMatch = titleStr.match(/^(.+?)\s+sent you a message request/i);
    const msgAccMatch = titleStr.match(/^(.+?)\s+accepted your message request/i);
    if (postMatch && postMatch[1]) {
      rawName = postMatch[1].trim();
    } else if (followMatch && followMatch[1]) {
      rawName = followMatch[1].trim();
    } else if (newMsgMatch && newMsgMatch[1]) {
      rawName = newMsgMatch[1].trim();
    } else if (msgReqMatch && msgReqMatch[1]) {
      rawName = msgReqMatch[1].trim();
    } else if (msgAccMatch && msgAccMatch[1]) {
      rawName = msgAccMatch[1].trim();
    }
  }

  let extractedConvUid = '';
  const convIdStr = String(raw.conversationId || raw.conversation_id || '').trim();
  const recipientUidStr = String(raw.userId || raw.recipientUid || raw.recipientId || '').trim();
  if (convIdStr.startsWith('conv_')) {
    const convParts = convIdStr.slice('conv_'.length).split('_');
    if (convParts.length === 2) {
      const [u1, u2] = convParts;
      if (recipientUidStr && u1 === recipientUidStr && u2) {
        extractedConvUid = u2;
      } else if (recipientUidStr && u2 === recipientUidStr && u1) {
        extractedConvUid = u1;
      }
    }
  }

  let resolvedUid =
    raw.authorId ||
    raw.author_id ||
    raw.actorId ||
    raw.actor_id ||
    raw.followerId ||
    raw.follower_id ||
    raw.authorUid ||
    raw.senderId ||
    raw.senderUid ||
    raw.fromUid ||
    extractedFollowUid ||
    extractedConvUid ||
    undefined;

  if (!resolvedUid && rawName) {
    const lowerName = String(rawName).trim().toLowerCase();
    if (
      lowerName === SUPER_ADMIN_NAME.toLowerCase() ||
      lowerName === 'shs virtual academy'
    ) {
      resolvedUid = SUPER_ADMIN_UID;
    } else {
      const bot = BOARDLY_BOT_ACCOUNTS.find(
        (b) =>
          b.displayName.toLowerCase() === lowerName ||
          (b.username && b.username.toLowerCase() === lowerName)
      );
      if (bot) {
        resolvedUid = bot.uid;
      }
    }
  }

  const authorAvatar =
    resolveCosmeticItemId(raw.authorEquippedAvatar, 'avatar') ||
    resolveCosmeticItemId(raw.equippedAvatar, 'avatar') ||
    resolveCosmeticItemId(raw.authorAvatar, 'avatar') ||
    resolveCosmeticItemId(raw.author_avatar, 'avatar') ||
    resolveCosmeticItemId(raw.followerAvatar, 'avatar') ||
    resolveCosmeticItemId(raw.actorAvatar, 'avatar') ||
    resolveCosmeticItemId(raw.senderAvatar, 'avatar') ||
    resolveCosmeticItemId(raw.avatar, 'avatar') ||
    resolveCosmeticItemId(raw.avatarUrl, 'avatar') ||
    null;

  const authorFrame =
    resolveCosmeticItemId(
      raw.authorFrame ||
        raw.author_frame ||
        raw.followerFrame ||
        raw.actorFrame ||
        raw.senderFrame ||
        raw.equippedFrame ||
        raw.frame,
      'frame'
    );

  return {
    authorId: resolvedUid ? String(resolvedUid) : undefined,
    actorId:
      raw.actorId || raw.followerId || resolvedUid
        ? String(raw.actorId || raw.followerId || resolvedUid)
        : undefined,
    followerId:
      raw.followerId || raw.actorId || resolvedUid
        ? String(raw.followerId || raw.actorId || resolvedUid)
        : undefined,
    authorName: rawName ? String(rawName) : undefined,
    authorAvatar,
    authorFrame,
    postId: extractedPostId ? String(extractedPostId) : undefined,
  };
}

export function normalizeNotificationType(
  rawType?: unknown,
  isAnnouncement?: boolean,
  title?: unknown,
  message?: unknown,
  link?: unknown,
  postId?: unknown
): NotificationType {
  const rt = String(rawType || '').trim().toLowerCase();
  if (isAnnouncement || rt === 'announcement') return 'announcement';
  if (rt === 'new_follower' || rt === 'follow' || rt === 'follower') return 'new_follower';
  if (rt === 'reward' || rt === 'koban' || rt === 'allotment') return 'reward';
  if (rt === 'crew' || rt === 'captain') return 'crew';

  const t = String(title || '').toLowerCase();
  const m = String(message || '').toLowerCase();
  const l = String(link || '').toLowerCase();
  const combined = `${t} ${m} ${l}`;

  // Detect follow notifications by text/id patterns
  if (
    t.includes('started following you') ||
    t.includes('new follower') ||
    t.includes('followed you')
  ) {
    return 'new_follower';
  }

  // Detect Reward notifications (Kobans, monthly captain allotments, referral bonus weeks)
  if (
    combined.includes('monthly allotment') ||
    combined.includes('leadership allowance') ||
    combined.includes('kobans credited') ||
    combined.includes('koban credited') ||
    /\+\d[\d,]*\s*kobans/.test(combined) ||
    combined.includes('5,000 kobans') ||
    combined.includes('bonus week of boardly pro') ||
    combined.includes('bonus week of boardly plus') ||
    combined.includes('signed up using your link') ||
    combined.includes('referral bonus')
  ) {
    return 'reward';
  }

  // Detect Crew / Nakama Captain notifications
  if (
    combined.includes('welcome to boardly crew') ||
    combined.includes('boardly crew ambassador') ||
    combined.includes('campus captain approved') ||
    combined.includes('nakama captain') ||
    combined.includes('squad upgraded to large crew') ||
    combined.includes('large crew status') ||
    combined.includes('referral code is crew-') ||
    combined.includes('your code is cap-') ||
    l.includes('/crew') ||
    l.includes('/captain')
  ) {
    return 'crew';
  }

  // Detect System notifications
  if (
    rt === 'system' ||
    combined.includes('boardly pro activated') ||
    combined.includes('boardly plus activated') ||
    combined.includes('koban request update') ||
    combined.includes('could not be approved')
  ) {
    return 'system';
  }

  if (rt === 'comment' || rt === 'reply' || t.includes('commented on') || t.includes('replied to')) {
    return 'comment';
  }
  if (rt === 'like' || rt === 'post_like' || t.includes('liked your') || t.includes('upvoted your')) {
    return 'like';
  }

  // Post notifications
  if (
    Boolean(postId) ||
    t.includes('posted:') ||
    m.includes('published a new') ||
    l.includes('/commons/post/') ||
    rt === 'following_post' ||
    rt === 'new_post' ||
    rt === 'following'
  ) {
    return 'following_post';
  }

  return 'system';
}

function normalizeDedupToken(str: string): string {
  return String(str || '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Generates a semantic deduplication key so duplicate notifications (e.g. same post published
 * or fanned out twice, or duplicate Crew/Captain/Reward notifications) collapse into one card.
 */
function getSemanticDedupKey(n: AppNotification): string {
  if (n.isAnnouncement || n.type === 'announcement') {
    return `ann_${n.announcementId || n.id}`;
  }

  if (n.type === 'new_follower') {
    let actor = n.authorId || n.followerId || n.actorId || '';
    if (!actor && n.id.startsWith('follow_')) {
      const parts = n.id.split('_');
      if (parts.length >= 3) actor = parts[1];
    }
    if (!actor) actor = normalizeDedupToken(n.title);
    return `follow_${actor}`;
  }

  if (n.type === 'following_post') {
    const cleanTitle = normalizeDedupToken(
      n.title.includes('posted:') ? n.title.split('posted:').slice(1).join(' ') : n.title
    );
    const cleanMsgPrefix = normalizeDedupToken(n.message).slice(0, 60);
    const authorKey = normalizeDedupToken(n.authorId || n.authorName || '');
    // If title is generic like "important", combine with message prefix so distinct posts aren't merged,
    // while identical posts ("IMPORTANT Russian Open Doors Scholarship" or "Harvard courses") merge cleanly.
    const contentSig =
      cleanTitle.length >= 12 ? cleanTitle : `${cleanTitle}_${cleanMsgPrefix}`;
    if (contentSig) {
      return `post_sig_${authorKey}_${contentSig}`;
    }
    if (n.postId) {
      return `post_id_${n.postId}`;
    }
  }

  return `${n.type}_${normalizeDedupToken(n.title)}_${normalizeDedupToken(n.message).slice(0, 80)}`;
}

export function isPostNotificationItem(
  n: Pick<AppNotification, 'type' | 'isAnnouncement' | 'title' | 'postId'>
): boolean {
  if (n.isAnnouncement || n.type === 'announcement') return false;
  if (
    n.type === 'reward' ||
    n.type === 'crew' ||
    n.type === 'system' ||
    n.type === 'new_follower' ||
    n.type === 'follow'
  ) {
    return false;
  }
  return (
    n.type === 'following_post' ||
    (n.type as string) === 'new_post' ||
    (n.type as string) === 'post' ||
    Boolean(n.postId) ||
    /\bposted:\s*/i.test(String(n.title || ''))
  );
}

function isDedicatedChatNotification(raw: AppNotification): boolean {
  const rawTypeStr = String(raw.rawType || raw.type || '').trim().toLowerCase();
  const rawLinkStr = String(raw.link || '').trim().toLowerCase();
  const rawTitleLower = String(raw.title || '').trim().toLowerCase();
  return (
    rawTypeStr === 'new_message' ||
    rawTypeStr === 'message' ||
    rawTypeStr === 'chat_message' ||
    rawTypeStr === 'chat_request' ||
    rawTypeStr === 'chat_request_accepted' ||
    rawTypeStr === 'message_request' ||
    rawLinkStr.startsWith('/messages') ||
    rawLinkStr.startsWith('/dashboard/messages') ||
    rawTitleLower.includes('message request') ||
    rawTitleLower.includes('new message from')
  );
}

function buildSnapshot(state: InternalStoreState): NotificationStoreSnapshot {
  const sanitizedUserList: AppNotification[] = [];

  const collectUserNotification = (raw: AppNotification, id: string) => {
    if (isDedicatedChatNotification(raw)) return;

    const isRead = Boolean(raw.read) || state.optimisticReadIds.has(id);
    const sanitizedTitle = sanitizeNotificationText(raw.title, raw.authorName);
    const sanitizedMessage = sanitizeNotificationText(raw.message, raw.authorName);
    const resolvedType = normalizeNotificationType(
      raw.type,
      raw.isAnnouncement,
      sanitizedTitle,
      sanitizedMessage,
      raw.link,
      raw.postId
    );

    const n: AppNotification = {
      ...raw,
      id,
      read: isRead,
      type: resolvedType,
      title: sanitizedTitle,
      message: sanitizedMessage,
    };

    // Read-time filter: post notifications may ONLY be shown if the current user currently follows the author
    if (isPostNotificationItem(n)) {
      const authorUid = String(n.authorId || n.actorId || '').trim();
      if (
        !state.followingLoaded ||
        !authorUid ||
        authorUid === state.userId ||
        !state.followingIds.has(authorUid)
      ) {
        return;
      }
    }

    sanitizedUserList.push(n);
  };

  state.d1Notifications.forEach((n, id) => collectUserNotification(n, id));
  state.firestoreNotifications.forEach((n, id) => collectUserNotification(n, id));

  const resolveCategory = (item: AppNotification) =>
    resolveNotificationDisplayCategory(item, normalizeNotificationType);

  const userDedup = deduplicateNotifications(sanitizedUserList, {
    userId: state.userId,
    optimisticReadIds: state.optimisticReadIds,
    toMillisFn: toMillis,
    resolveCategory,
  });

  // Deduplicate announcements by ID and sanitize text
  const seenAnnIds = new Set<string>();
  const announcementNotifications: AppNotification[] = [];
  for (const a of state.announcements) {
    if (!a.id || seenAnnIds.has(a.id)) continue;
    seenAnnIds.add(a.id);
    const isPinnedWelcome = a.id === WELCOME_ANNOUNCEMENT_ID || Boolean(a.isPinned);
    const isRead =
      state.readAnnouncementIds.has(a.id) || state.optimisticReadIds.has(a.id);
    announcementNotifications.push({
      id: a.id,
      type: 'announcement',
      title: sanitizeNotificationText(a.title),
      message: sanitizeNotificationText(a.message),
      createdAt: a.createdAt,
      read: isRead,
      isPinned: isPinnedWelcome,
      isAnnouncement: true,
      announcementId: a.id,
      publishedBy: a.authorName || 'Superadmin',
    });
  }

  // Deduplicate across announcements + user notifications so identical content never appears twice in All
  const combinedDedup = deduplicateNotifications(
    [...announcementNotifications, ...userDedup.items],
    {
      userId: state.userId,
      optimisticReadIds: state.optimisticReadIds,
      toMillisFn: toMillis,
      resolveCategory,
    }
  );

  dedupIdAliases.clear();
  userDedup.aliasMap.forEach((aliases, primaryId) => {
    dedupIdAliases.set(primaryId, new Set(aliases));
  });
  combinedDedup.aliasMap.forEach((aliases, primaryId) => {
    const existing = dedupIdAliases.get(primaryId) || new Set<string>();
    aliases.forEach((aid) => existing.add(aid));
    // Also flatten aliases of any merged IDs so marking one read marks all backing docs
    aliases.forEach((aid) => {
      const sub = userDedup.aliasMap.get(aid);
      if (sub) sub.forEach((s) => existing.add(s));
    });
    dedupIdAliases.set(primaryId, existing);
  });

  const combined = combinedDedup.items;
  const userNotifications = userDedup.items;

  // SINGLE SOURCE OF TRUTH: unreadCount is strictly the number of notifications where read === false
  const unreadCount = combined.filter((n) => !n.read).length;

  return {
    userId: state.userId,
    notifications: combined,
    userNotifications,
    announcements: state.announcements,
    readAnnouncementIds: new Set(state.readAnnouncementIds),
    followingIds: new Set(state.followingIds),
    followingLoaded: state.followingLoaded,
    unreadCount,
    loading: state.loading,
    initialized: state.initialized,
  };
}

function emitStoreChange(): void {
  const snapshot = buildSnapshot(activeStore);
  storeSubscribers.forEach(({ userId, notify }) => {
    try {
      if (userId === snapshot.userId) notify(snapshot);
      else notify(emptyNotificationSnapshot(userId, Boolean(snapshot.userId)));
    } catch {
      // Ignore subscriber error
    }
  });
}

function emptyNotificationSnapshot(userId: string, loading: boolean): NotificationStoreSnapshot {
  return {
    userId,
    notifications: [],
    userNotifications: [],
    announcements: [],
    readAnnouncementIds: new Set(),
    followingIds: new Set(),
    followingLoaded: false,
    unreadCount: 0,
    loading,
    initialized: false,
  };
}

export function getNotificationStoreSnapshot(userId = ''): NotificationStoreSnapshot {
  if (!userId || activeStore.userId !== userId) {
    return emptyNotificationSnapshot(userId, Boolean(userId));
  }
  return buildSnapshot(activeStore);
}

/**
 * Updates the current user's following set in the notification store immediately on follow/unfollow
 * and cleans up any post notifications from unfollowed authors.
 */
export function updateNotificationStoreFollowingIds(
  userId: string,
  nextFollowingIds: Iterable<string>,
  unfollowedAuthorId?: string
): void {
  if (!userId || activeStore.userId !== userId) return;
  const cleanSet = new Set<string>();
  for (const rawId of nextFollowingIds) {
    const id = String(rawId || '').trim();
    if (id && id !== userId) {
      cleanSet.add(id);
    }
  }
  activeStore.followingIds = cleanSet;
  activeStore.followingLoaded = true;
  cachedFollowingSetByUser.set(userId, { at: Date.now(), ids: new Set(cleanSet) });

  const fsIdsToDelete: string[] = [];
  activeStore.d1Notifications.forEach((n, id) => {
    if (isPostNotificationItem(n)) {
      const authorUid = String(n.authorId || n.actorId || '').trim();
      if (
        !authorUid ||
        authorUid === userId ||
        !cleanSet.has(authorUid) ||
        (unfollowedAuthorId && authorUid === unfollowedAuthorId)
      ) {
        activeStore.d1Notifications.delete(id);
      }
    }
  });

  activeStore.firestoreNotifications.forEach((n, id) => {
    if (isPostNotificationItem(n)) {
      const authorUid = String(n.authorId || n.actorId || '').trim();
      if (
        !authorUid ||
        authorUid === userId ||
        !cleanSet.has(authorUid) ||
        (unfollowedAuthorId && authorUid === unfollowedAuthorId)
      ) {
        activeStore.firestoreNotifications.delete(id);
        fsIdsToDelete.push(id);
      }
    }
  });

  emitStoreChange();

  if (fsIdsToDelete.length > 0) {
    void Promise.all(
      fsIdsToDelete.slice(0, 50).map((id) =>
        Promise.all([
          deleteDoc(doc(db, 'notifications', id)).catch(() => {}),
          deleteDoc(doc(db, 'users', userId, 'notifications', id)).catch(() => {}),
        ])
      )
    );
  }
}

export function triggerUnreadNotificationsRefresh(): void {
  if (activeStore.userId) {
    void syncUserNotificationsStore(activeStore.userId);
  }
  unreadRefreshSubscribers.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore subscriber execution error
    }
  });
}

async function getOptionalBearerHeader(): Promise<Record<string, string>> {
  try {
    const token = await auth.currentUser?.getIdToken(false);
    if (token) {
      return { Authorization: `Bearer ${token}` };
    }
  } catch {
    // Ignore token retrieval failure
  }
  return {};
}

/**
 * Validates if the user is a superadmin before performing administrative actions.
 */
export function isUserSuperAdmin(user: { uid?: string; email?: string | null } | null): boolean {
  if (!user) return false;
  const uid = user.uid || '';
  const email = (user.email || '').toLowerCase();
  return (
    uid === SUPER_ADMIN_UID ||
    email === SUPER_ADMIN_EMAIL.toLowerCase() ||
    email === SUPER_ADMIN_EMAIL_SUPPORT.toLowerCase()
  );
}

/**
 * Fetches the pinned "Welcome to Boardly" announcement from D1 (/api/announcements/welcome)
 * with Firestore fallback. Supports both `userStatus` and `welcomeStatus` response keys.
 */
let welcomeAnnouncementCache: {
  key: string;
  data: { announcement: AnnouncementItem; userStatus: { welcomed: boolean; read: boolean } | null };
  expiresAt: number;
} | null = null;
const welcomeAnnouncementInFlight = new Map<
  string,
  Promise<{ announcement: AnnouncementItem; userStatus: { welcomed: boolean; read: boolean } | null }>
>();

export async function fetchWelcomeAnnouncement(userId?: string): Promise<{
  announcement: AnnouncementItem;
  userStatus: { welcomed: boolean; read: boolean } | null;
}> {
  const cacheKey = userId || 'anon';
  if (
    welcomeAnnouncementCache &&
    welcomeAnnouncementCache.key === cacheKey &&
    Date.now() < welcomeAnnouncementCache.expiresAt
  ) {
    return welcomeAnnouncementCache.data;
  }
  const existing = welcomeAnnouncementInFlight.get(cacheKey);
  if (existing) {
    return existing;
  }

  const p = (async () => {
    let d1Item: AnnouncementItem | null = null;
    let userStatus: { welcomed: boolean; read: boolean } | null = null;

    try {
      const headers = await getOptionalBearerHeader();
      const qs = userId ? `?userId=${encodeURIComponent(userId)}` : '';
      const resp = await fetch(`/api/announcements/welcome${qs}`, {
        headers,
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data?.announcement) {
          const a = data.announcement;
          d1Item = {
            id: a.id || WELCOME_ANNOUNCEMENT_ID,
            title: a.title || DEFAULT_WELCOME_ANNOUNCEMENT.title,
            message: a.message || DEFAULT_WELCOME_ANNOUNCEMENT.message,
            isPinned: true,
            authorId: a.authorId || DEFAULT_WELCOME_ANNOUNCEMENT.authorUid,
            authorEmail: a.authorEmail || DEFAULT_WELCOME_ANNOUNCEMENT.authorEmail,
            authorName: a.authorName || DEFAULT_WELCOME_ANNOUNCEMENT.authorName,
            createdAt: a.updatedAtMs || a.createdAtMs || a.updatedAt || a.createdAt || Date.now(),
          };
        }
        const statusRaw = data?.userStatus || data?.welcomeStatus;
        if (statusRaw && typeof statusRaw === 'object') {
          userStatus = {
            welcomed: Boolean(statusRaw.welcomed),
            read: Boolean(statusRaw.read),
          };
        }
      }
    } catch {
      // Ignore fetch error, fall back to default
    }

    if (!d1Item) {
      try {
        const snap = await getDoc(doc(db, 'announcements', WELCOME_ANNOUNCEMENT_ID));
        if (snap.exists()) {
          const data = snap.data();
          d1Item = {
            id: WELCOME_ANNOUNCEMENT_ID,
            title: data.title || DEFAULT_WELCOME_ANNOUNCEMENT.title,
            message: data.message || DEFAULT_WELCOME_ANNOUNCEMENT.message,
            isPinned: true,
            authorId: data.authorId || DEFAULT_WELCOME_ANNOUNCEMENT.authorUid,
            authorEmail: data.authorEmail || DEFAULT_WELCOME_ANNOUNCEMENT.authorEmail,
            authorName: data.authorName || 'Superadmin',
            createdAt: data.updatedAt || data.createdAt || Date.now(),
          };
        }
      } catch {
        // Fall back to default announcement
      }
    }

    const fallback: AnnouncementItem = d1Item || {
      id: WELCOME_ANNOUNCEMENT_ID,
      title: DEFAULT_WELCOME_ANNOUNCEMENT.title,
      message: DEFAULT_WELCOME_ANNOUNCEMENT.message,
      isPinned: true,
      authorId: DEFAULT_WELCOME_ANNOUNCEMENT.authorUid,
      authorEmail: DEFAULT_WELCOME_ANNOUNCEMENT.authorEmail,
      authorName: DEFAULT_WELCOME_ANNOUNCEMENT.authorName,
      createdAt: Date.now(),
    };

    const result = { announcement: fallback, userStatus };
    welcomeAnnouncementCache = {
      key: cacheKey,
      data: result,
      expiresAt: Date.now() + 60_000,
    };
    return result;
  })();

  welcomeAnnouncementInFlight.set(cacheKey, p);
  try {
    return await p;
  } finally {
    welcomeAnnouncementInFlight.delete(cacheKey);
  }
}

/**
 * Superadmin: Update the pinned "Welcome to Boardly" announcement in both D1 and Firestore.
 */
export async function updateWelcomeAnnouncement(params: {
  title: string;
  message: string;
  adminUser: { uid: string; email?: string | null; displayName?: string | null };
}): Promise<AnnouncementItem> {
  const { title, message, adminUser } = params;
  if (!isUserSuperAdmin(adminUser)) {
    throw new Error('Unauthorized: Only the superadmin can edit the Welcome announcement.');
  }

  const cleanTitle = title.trim();
  const cleanMessage = message.trim();
  if (!cleanTitle || !cleanMessage) {
    throw new Error('Both title and message are required.');
  }

  const headers = await getOptionalBearerHeader();
  await fetch('/api/announcements/welcome', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify({
      title: cleanTitle,
      message: cleanMessage,
    }),
  }).catch(() => {});

  try {
    await setDoc(
      doc(db, 'announcements', WELCOME_ANNOUNCEMENT_ID),
      {
        title: cleanTitle,
        message: cleanMessage,
        isPinned: true,
        authorId: adminUser.uid,
        authorEmail: adminUser.email || '',
        authorName: adminUser.displayName || 'Superadmin',
        updatedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Continue despite Firestore mirror write error
  }

  invalidateAnnouncementsCache();
  triggerUnreadNotificationsRefresh();

  return {
    id: WELCOME_ANNOUNCEMENT_ID,
    title: cleanTitle,
    message: cleanMessage,
    isPinned: true,
    authorId: adminUser.uid,
    authorEmail: adminUser.email || '',
    authorName: adminUser.displayName || 'Superadmin',
    createdAt: Date.now(),
  };
}

const ensuredWelcomeSessionSet = new Set<string>();

/**
 * Ensures every user receives the pinned "Welcome to Boardly" announcement once.
 */
export async function ensureWelcomeNotificationForUser(userId: string): Promise<void> {
  if (!userId || ensuredWelcomeSessionSet.has(userId)) return;
  const storageKey = `boardly_welcomed_v1_${userId}`;
  try {
    if (typeof window !== 'undefined' && window.localStorage.getItem(storageKey) === '1') {
      ensuredWelcomeSessionSet.add(userId);
      return;
    }
  } catch {
    // Ignore storage read error
  }
  ensuredWelcomeSessionSet.add(userId);
  const store = activeStore;

  try {
    const headers = await getOptionalBearerHeader();
    const d1Resp = await fetch('/api/announcements/welcome/ensure', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ userId }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);

    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(storageKey, '1');
      }
    } catch {
      // Ignore storage write error
    }

    if (d1Resp?.read && activeStore === store && store.userId === userId) {
      store.readAnnouncementIds.add(WELCOME_ANNOUNCEMENT_ID);
      store.optimisticReadIds.add(WELCOME_ANNOUNCEMENT_ID);
      emitStoreChange();
    }

    const welcomeTitle = d1Resp?.announcement?.title || DEFAULT_WELCOME_ANNOUNCEMENT.title;
    const welcomeMessage = d1Resp?.announcement?.message || DEFAULT_WELCOME_ANNOUNCEMENT.message;

    try {
      const userRef = doc(db, 'users', userId);
      const userSnap = await getDoc(userRef);
      const alreadyWelcomedFirestore = userSnap.exists() && Boolean(userSnap.data()?.welcomed);

      if (!alreadyWelcomedFirestore) {
        await setDoc(
          userRef,
          {
            welcomed: true,
            welcomedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
    } catch {
      // Ignore Firestore write error
    }

    try {
      const welcomeDocRef = doc(db, 'announcements', WELCOME_ANNOUNCEMENT_ID);
      const welcomeSnap = await getDoc(welcomeDocRef);
      if (!welcomeSnap.exists()) {
        await setDoc(welcomeDocRef, {
          title: welcomeTitle,
          message: welcomeMessage,
          isPinned: true,
          authorId: DEFAULT_WELCOME_ANNOUNCEMENT.authorUid,
          authorEmail: DEFAULT_WELCOME_ANNOUNCEMENT.authorEmail,
          authorName: DEFAULT_WELCOME_ANNOUNCEMENT.authorName,
          createdAt: serverTimestamp(),
        });
      }
    } catch {
      // Ignore announcement creation error
    }
  } catch (err) {
    console.warn('[notificationService] ensureWelcomeNotificationForUser notice:', err);
  }
}

/**
 * Superadmin: Post a global announcement to all users.
 */
export async function createAnnouncement(params: {
  title: string;
  message: string;
  targetAudience?: AnnouncementTargetAudience;
  adminUser: { uid: string; email?: string | null; displayName?: string | null };
}): Promise<string> {
  const { title, message, targetAudience = 'all', adminUser } = params;

  if (!isUserSuperAdmin(adminUser)) {
    throw new Error('Unauthorized: Only the superadmin can create announcements.');
  }

  const cleanTitle = title.trim();
  const cleanMessage = message.trim();

  if (!cleanTitle) {
    throw new Error('Announcement title cannot be empty.');
  }
  if (!cleanMessage) {
    throw new Error('Announcement message cannot be empty.');
  }

  const docRef = await addDoc(collection(db, 'announcements'), {
    title: cleanTitle,
    message: cleanMessage,
    isPinned: false,
    targetAudience,
    authorId: adminUser.uid,
    authorEmail: adminUser.email || '',
    authorName: adminUser.displayName || 'Superadmin',
    createdAt: serverTimestamp(),
  });

  invalidateAnnouncementsCache();
  triggerUnreadNotificationsRefresh();
  return docRef.id;
}

/**
 * Superadmin: Delete a global announcement.
 */
export async function deleteAnnouncement(
  announcementId: string,
  adminUser: { uid: string; email?: string | null }
): Promise<void> {
  if (!isUserSuperAdmin(adminUser)) {
    throw new Error('Unauthorized: Only the superadmin can delete announcements.');
  }

  await deleteDoc(doc(db, 'announcements', announcementId));
  invalidateAnnouncementsCache();
  triggerUnreadNotificationsRefresh();
}

let cachedAnnouncements: { data: AnnouncementItem[]; expires: number } | null = null;

export function invalidateAnnouncementsCache() {
  cachedAnnouncements = null;
  welcomeAnnouncementCache = null;
}

/**
 * Fetches all global announcements ordered with pinned "Welcome to Boardly" first, then newest first.
 */
export async function fetchAnnouncements(limitCount = 50, userId?: string): Promise<AnnouncementItem[]> {
  if (cachedAnnouncements && Date.now() < cachedAnnouncements.expires) {
    return cachedAnnouncements.data.slice(0, limitCount);
  }

  const store = activeStore;
  const effectiveUserId = userId || store.userId;
  try {
    const [{ announcement: welcomeItem, userStatus }, snap] = await Promise.all([
      fetchWelcomeAnnouncement(effectiveUserId),
      getDocs(
        query(collection(db, 'announcements'), orderBy('createdAt', 'desc'), limit(limitCount))
      ).catch(() => null),
    ]);

    if (userStatus?.read && activeStore === store && effectiveUserId && effectiveUserId === store.userId) {
      store.readAnnouncementIds.add(WELCOME_ANNOUNCEMENT_ID);
    }

    const firestoreItems: AnnouncementItem[] = snap
      ? snap.docs
          .filter((d) => d.id !== WELCOME_ANNOUNCEMENT_ID)
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              title: data.title || '',
              message: data.message || '',
              isPinned: Boolean(data.isPinned),
              targetAudience: (data.targetAudience as AnnouncementTargetAudience) || 'all',
              authorId: data.authorId || '',
              authorEmail: data.authorEmail || '',
              authorName: data.authorName || 'Superadmin',
              createdAt: data.createdAt || null,
            };
          })
      : [];

    const list: AnnouncementItem[] = [{ ...welcomeItem, isPinned: true }, ...firestoreItems];
    cachedAnnouncements = { data: list, expires: Date.now() + 30000 };
    return list.slice(0, limitCount);
  } catch (err: unknown) {
    console.warn('[notificationService] Error fetching announcements:', err);
    const fallbackWelcome: AnnouncementItem = {
      id: WELCOME_ANNOUNCEMENT_ID,
      title: DEFAULT_WELCOME_ANNOUNCEMENT.title,
      message: DEFAULT_WELCOME_ANNOUNCEMENT.message,
      isPinned: true,
      authorId: DEFAULT_WELCOME_ANNOUNCEMENT.authorUid,
      authorEmail: DEFAULT_WELCOME_ANNOUNCEMENT.authorEmail,
      authorName: DEFAULT_WELCOME_ANNOUNCEMENT.authorName,
      createdAt: Date.now(),
    };
    return cachedAnnouncements?.data
      ? cachedAnnouncements.data.slice(0, limitCount)
      : [fallbackWelcome];
  }
}

/**
 * Creates notifications for all followers of a user when they publish a post (resource, file, doubt, or formula sheet).
 * Anonymous posts MUST NEVER notify followers so the author's identity is never leaked.
 * Deterministic IDs (`post_${postId}_follower_${followerUid}`) prevent duplicates on edit or retry.
 */
export async function notifyFollowersOfPost(params: {
  followerUids: string[];
  authorId: string;
  authorName: string;
  authorAvatar?: string | null;
  authorFrame?: string | null;
  postId: string;
  postSlug?: string;
  postTitle: string;
  postType?: string;
  postDescription?: string;
  isAnonymous?: boolean;
}): Promise<void> {
  if (params.isAnonymous) {
    return;
  }

  const {
    followerUids,
    authorId,
    authorName,
    authorAvatar = null,
    authorFrame = null,
    postId,
    postSlug,
    postTitle,
    postType = 'notes',
    postDescription = '',
  } = params;

  if (!authorId || !postId || !followerUids || followerUids.length === 0) return;

  const uniqueFollowers = Array.from(
    new Set(followerUids.map((u) => String(u || '').trim()).filter((u) => u && u !== authorId))
  );
  if (uniqueFollowers.length === 0) return;

  const cleanAuthor = (authorName || 'Student').trim();
  const cleanTitle = (postTitle || 'New post').trim();
  const notifTitle = `${cleanAuthor} posted: ${cleanTitle}`;
  const notifMessage = postDescription
    ? postDescription.trim().slice(0, 140)
    : `Published a new ${postType} in Commons.`;
  const nowMs = Date.now();

  // 1. Persist to D1 (/api/notifications)
  try {
    const headers = await getOptionalBearerHeader();
    const payload = uniqueFollowers.map((followerUid) => ({
      id: `post_${postId}_follower_${followerUid}`,
      userId: followerUid,
      type: 'following_post',
      title: notifTitle,
      message: notifMessage,
      link: null,
      read: false,
      authorId,
      authorName: cleanAuthor,
      authorAvatar,
      authorFrame,
      postId,
      postSlug: postSlug || null,
      postType,
      isAnonymous: false,
      createdAtMs: nowMs,
    }));
    await fetch('/api/notifications', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ notifications: payload }),
    }).catch(() => {});
  } catch {
    // Ignore D1 mirror error
  }

  // 2. Persist to Firestore (`notifications` collection with deterministic doc ID so it never duplicates)
  try {
    const batch = writeBatch(db);
    let count = 0;

    for (const followerUid of uniqueFollowers) {
      const deterministicId = `post_${postId}_follower_${followerUid}`;
      const ref = doc(db, 'notifications', deterministicId);
      batch.set(
        ref,
        {
          userId: followerUid,
          type: 'following_post',
          title: notifTitle,
          message: notifMessage,
          link: null,
          authorId,
          actorId: authorId,
          authorName: cleanAuthor,
          authorAvatar: authorAvatar || null,
          authorFrame: authorFrame || null,
          postId,
          postSlug: postSlug || null,
          postType,
          read: false,
          createdAt: serverTimestamp(),
        },
        { merge: true }
      );
      count++;
      if (count >= 400) break;
    }

    if (count > 0) {
      await batch.commit();
    }
  } catch (err: unknown) {
    console.warn('[notificationService] Firestore notifyFollowersOfPost notice:', err);
  }
}

/**
 * Creates a "new_follower" notification ("X started following you") when `followerId` follows `targetUserId`.
 * Stores type and actorId without full URLs so route building is dynamic.
 */
export async function notifyUserOfNewFollower(params: {
  targetUserId: string;
  followerId: string;
  followerName: string;
  followerAvatar?: string | null;
  followerFrame?: string | null;
}): Promise<void> {
  const {
    targetUserId,
    followerId,
    followerName,
    followerAvatar = null,
    followerFrame = null,
  } = params;
  if (!targetUserId || !followerId || targetUserId === followerId) return;

  const cleanName = (followerName || 'A student').trim();
  const deterministicId = `follow_${followerId}_${targetUserId}`;
  const title = `${cleanName} started following you`;
  const message = 'Tap to view their profile.';
  const nowMs = Date.now();

  try {
    const headers = await getOptionalBearerHeader();
    await fetch('/api/notifications', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({
        notifications: [
          {
            id: deterministicId,
            userId: targetUserId,
            type: 'new_follower',
            title,
            message,
            link: null,
            read: false,
            authorId: followerId,
            followerId,
            actorId: followerId,
            authorName: cleanName,
            authorAvatar: followerAvatar,
            authorFrame: followerFrame,
            createdAtMs: nowMs,
          },
        ],
      }),
    }).catch(() => {});
  } catch {
    // Ignore D1 mirror error
  }

  try {
    await setDoc(
      doc(db, 'notifications', deterministicId),
      {
        userId: targetUserId,
        type: 'new_follower',
        title,
        message,
        link: null,
        authorId: followerId,
        followerId,
        actorId: followerId,
        authorName: cleanName,
        authorAvatar: followerAvatar || null,
        authorFrame: followerFrame || null,
        read: false,
        createdAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Ignore Firestore write error
  }
}

/**
 * Fetches the IDs of announcements that the current user has already marked as read.
 */
export async function fetchReadAnnouncementIds(userId: string): Promise<Set<string>> {
  if (!userId) return new Set();
  const readSet = new Set<string>();

  try {
    const headers = await getOptionalBearerHeader();
    const [snap, welcomeRes, d1NotifRes] = await Promise.all([
      getDocs(query(collection(db, 'users', userId, 'readAnnouncements'), limit(100))).catch(() => null),
      fetchWelcomeAnnouncement(userId).catch(() => null),
      fetch(`/api/notifications?userId=${encodeURIComponent(userId)}`, {
        headers,
        cache: 'no-store',
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);

    if (snap) {
      snap.docs.forEach((d) => readSet.add(d.id));
    }
    if (welcomeRes?.userStatus?.read) {
      readSet.add(WELCOME_ANNOUNCEMENT_ID);
    }
    if (d1NotifRes?.welcomeRead) {
      readSet.add(WELCOME_ANNOUNCEMENT_ID);
    }
    if (Array.isArray(d1NotifRes?.readAnnouncementIds)) {
      d1NotifRes.readAnnouncementIds.forEach((id: string) => {
        if (id) readSet.add(String(id));
      });
    }
  } catch (err: unknown) {
    console.warn('[notificationService] Failed to fetch read announcements:', err);
  }

  return readSet;
}

const cachedFollowingSetByUser = new Map<string, { at: number; ids: Set<string> }>();
const FOLLOWING_CACHE_TTL_MS = 5 * 60 * 1000;

async function fetchCurrentUserFollowingSet(userId: string): Promise<Set<string>> {
  const ids = new Set<string>();
  if (!userId) return ids;
  const cached = cachedFollowingSetByUser.get(userId);
  if (cached && Date.now() - cached.at < FOLLOWING_CACHE_TTL_MS) {
    return new Set(cached.ids);
  }
  try {
    const [userSnap, pubSnap, followsSnap] = await Promise.all([
      getDocs(query(collection(db, 'users', userId, 'following'), limit(200))).catch(() => null),
      getDocs(query(collection(db, 'publicProfiles', userId, 'following'), limit(200))).catch(
        () => null
      ),
      getDocs(
        query(collection(db, 'follows'), where('followerId', '==', userId), limit(200))
      ).catch(() => null),
    ]);

    if (userSnap) {
      userSnap.docs.forEach((d) => {
        if (d.id && d.id !== userId) ids.add(d.id);
      });
    }
    if (pubSnap) {
      pubSnap.docs.forEach((d) => {
        if (d.id && d.id !== userId) ids.add(d.id);
      });
    }
    if (followsSnap) {
      followsSnap.docs.forEach((d) => {
        const followingId = d.data()?.followingId;
        if (followingId && String(followingId) !== userId) {
          ids.add(String(followingId));
        }
      });
    }
    cachedFollowingSetByUser.set(userId, { at: Date.now(), ids: new Set(ids) });
  } catch (err) {
    console.warn('[notificationService] fetchCurrentUserFollowingSet notice:', err);
  }
  return ids;
}

async function cleanupUnfollowedPostNotifications(
  userId: string,
  followingSet: Set<string>,
  unfollowedNotifIds: string[]
): Promise<void> {
  if (!userId) return;

  const uniqueFsIds = Array.from(new Set(unfollowedNotifIds)).filter(
    (id) => id && !cleanedUnfollowedNotifIds.has(id)
  );
  uniqueFsIds.forEach((id) => cleanedUnfollowedNotifIds.add(id));

  if (uniqueFsIds.length > 0) {
    void Promise.all(
      uniqueFsIds.slice(0, 50).map((id) =>
        Promise.all([
          deleteDoc(doc(db, 'notifications', id)).catch(() => {}),
          deleteDoc(doc(db, 'users', userId, 'notifications', id)).catch(() => {}),
        ])
      )
    );
  }

  if (!cleanedUnfollowedUsersSession.has(userId)) {
    cleanedUnfollowedUsersSession.add(userId);
    void (async () => {
      try {
        const headers = await getOptionalBearerHeader();
        await fetch('/api/notifications/cleanup-unfollowed', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...headers,
          },
          body: JSON.stringify({
            userId,
            followingIds: Array.from(followingSet),
          }),
        }).catch(() => {});

        // Also check users/{userId}/notifications subcollection for any legacy post notifications from unfollowed authors
        const subSnap = await getDocs(
          query(collection(db, 'users', userId, 'notifications'), limit(100))
        ).catch(() => null);
        if (subSnap && !subSnap.empty) {
          const subDeletes: Promise<unknown>[] = [];
          subSnap.docs.forEach((d) => {
            const data = d.data();
            const actorMeta = extractNotificationActorMeta(data, d.id);
            const cleanTitle = sanitizeNotificationText(data.title, actorMeta.authorName);
            const cleanMsg = sanitizeNotificationText(data.message, actorMeta.authorName);
            const resolvedType = normalizeNotificationType(
              data.type,
              false,
              cleanTitle,
              cleanMsg,
              data.link,
              actorMeta.postId
            );
            const isPost = isPostNotificationItem({
              type: resolvedType,
              isAnnouncement: false,
              title: cleanTitle,
              postId: actorMeta.postId,
            });
            if (isPost) {
              const authorUid = String(actorMeta.authorId || actorMeta.actorId || '').trim();
              if (!authorUid || authorUid === userId || !followingSet.has(authorUid)) {
                subDeletes.push(
                  deleteDoc(doc(db, 'users', userId, 'notifications', d.id)).catch(() => {})
                );
              }
            }
          });
          if (subDeletes.length > 0) {
            await Promise.all(subDeletes);
          }
        }
      } catch {
        // Ignore background cleanup error
      }
    })();
  }
}

/**
 * Synchronizes the single-source-of-truth notification store with D1 and Firestore.
 */
export async function syncUserNotificationsStore(userId: string): Promise<void> {
  const store = activeStore;
  if (!userId || store.userId !== userId) return;
  if (syncInFlight?.store === store) return syncInFlight.promise;

  const doSync = async () => {
    try {
      if (!activeStore.initialized) {
        void ensureWelcomeNotificationForUser(userId).catch(() => {});
      }
      const [headers, followingSet] = await Promise.all([
        getOptionalBearerHeader(),
        fetchCurrentUserFollowingSet(userId),
      ]);

      if (activeStore !== store) return;
      store.followingIds = followingSet;
      store.followingLoaded = true;

      const followingParam = encodeURIComponent(Array.from(followingSet).join(','));

      const [d1Data, announcements, firestoreReadAnns, fsNotifSnap] =
        await Promise.all([
          fetch(
            `/api/notifications?userId=${encodeURIComponent(userId)}&followingKnown=1&followingIds=${followingParam}`,
            {
              headers,
              cache: 'no-store',
            }
          )
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
          fetchAnnouncements(50, userId),
          getDocs(query(collection(db, 'users', userId, 'readAnnouncements'), limit(100))).catch(() => null),
          // Only fetch one-time Firestore notifications if real-time listener is not already active
          activeFirestoreUnsub
            ? Promise.resolve(null)
            : getDocs(
                query(
                  collection(db, 'notifications'),
                  where('userId', '==', userId),
                  limit(100)
                )
              ).catch(() => null),
        ]);

      if (activeStore !== store) return;

      // Update readAnnouncementIds from all sources
      if (firestoreReadAnns) {
        firestoreReadAnns.docs.forEach((d) => activeStore.readAnnouncementIds.add(d.id));
      }
      if (d1Data?.welcomeRead) {
        activeStore.readAnnouncementIds.add(WELCOME_ANNOUNCEMENT_ID);
      }
      if (Array.isArray(d1Data?.readAnnouncementIds)) {
        d1Data.readAnnouncementIds.forEach((id: string) => {
          if (id) activeStore.readAnnouncementIds.add(String(id));
        });
      }

      const unfollowedToCleanup: string[] = [];

      // Update D1 notifications map (filtering out any post notifications from non-followed authors)
      if (Array.isArray(d1Data?.notifications)) {
        const nextD1Map = new Map<string, AppNotification>();
        for (const item of d1Data.notifications) {
          const id = String(item.id || '');
          if (!id || id === WELCOME_ANNOUNCEMENT_ID) continue;
          const isRead = Boolean(item.read) || activeStore.optimisticReadIds.has(id);
          if (isRead) {
            activeStore.optimisticReadIds.add(id);
          }
          const rawCreated = item.createdAtMs ?? item.createdAt ?? null;
          const parsedMs = toMillis(rawCreated);
          const actorMeta = extractNotificationActorMeta(item, id);
          const cleanTitle = sanitizeNotificationText(item.title, actorMeta.authorName);
          const cleanMsg = sanitizeNotificationText(item.message, actorMeta.authorName);
          const notifItem: AppNotification = {
            id,
            type: normalizeNotificationType(
              item.type,
              false,
              cleanTitle,
              cleanMsg,
              item.link,
              actorMeta.postId
            ),
            title: cleanTitle,
            message: cleanMsg,
            createdAt: parsedMs > 0 ? parsedMs : rawCreated,
            read: isRead,
            isPinned: Boolean(item.isPinned),
            link: item.link || null,
            authorId: actorMeta.authorId,
            actorId: actorMeta.actorId,
            followerId: actorMeta.followerId,
            authorName: actorMeta.authorName,
            authorAvatar: actorMeta.authorAvatar,
            authorFrame: actorMeta.authorFrame,
            postId: actorMeta.postId,
            postSlug: item.postSlug,
            postType: item.postType,
            rawType: item.type ? String(item.type) : undefined,
            conversationId: item.conversationId || item.conversation_id || undefined,
            requestId: item.requestId || item.request_id || undefined,
            senderId: item.senderId || item.senderUid || actorMeta.authorId || undefined,
          };

          if (isPostNotificationItem(notifItem)) {
            const authorUid = String(notifItem.authorId || notifItem.actorId || '').trim();
            if (!authorUid || authorUid === userId || !followingSet.has(authorUid)) {
              unfollowedToCleanup.push(id);
              continue;
            }
          }

          nextD1Map.set(id, notifItem);
        }
        activeStore.d1Notifications = nextD1Map;
      }

      // Update Firestore notifications map if snapshot was fetched (or prune existing map against followingSet)
      if (fsNotifSnap) {
        const nextFsMap = new Map<string, AppNotification>();
        const seenSemKeys = new Map<string, string>();
        const dupIdsToDelete: string[] = [];

        fsNotifSnap.docs.forEach((d) => {
          const data = d.data();
          if (data?.announcementId === WELCOME_ANNOUNCEMENT_ID) return;
          const isRead = Boolean(data.read) || activeStore.optimisticReadIds.has(d.id);
          if (isRead) {
            activeStore.optimisticReadIds.add(d.id);
          }
          const actorMeta = extractNotificationActorMeta(data, d.id);
          const cleanTitle = sanitizeNotificationText(data.title, actorMeta.authorName);
          const cleanMsg = sanitizeNotificationText(data.message, actorMeta.authorName);
          const notifItem: AppNotification = {
            id: d.id,
            type: normalizeNotificationType(
              data.type,
              false,
              cleanTitle,
              cleanMsg,
              data.link,
              actorMeta.postId
            ),
            title: cleanTitle,
            message: cleanMsg,
            createdAt: data.createdAt || data.createdAtMs || null,
            read: isRead,
            isPinned: Boolean(data.isPinned),
            link: data.link || null,
            authorId: actorMeta.authorId,
            actorId: actorMeta.actorId,
            followerId: actorMeta.followerId,
            authorName: actorMeta.authorName,
            authorAvatar: actorMeta.authorAvatar,
            authorFrame: actorMeta.authorFrame,
            postId: actorMeta.postId,
            postSlug: data.postSlug,
            postType: data.postType,
            rawType: data.type ? String(data.type) : undefined,
            conversationId: data.conversationId || data.conversation_id || undefined,
            requestId: data.requestId || data.request_id || undefined,
            senderId: data.senderId || data.senderUid || actorMeta.authorId || undefined,
          };

          if (isPostNotificationItem(notifItem)) {
            const authorUid = String(notifItem.authorId || notifItem.actorId || '').trim();
            if (!authorUid || authorUid === userId || !followingSet.has(authorUid)) {
              unfollowedToCleanup.push(d.id);
              return;
            }
          }

          const semKey = getSemanticDedupKey(notifItem);
          if (seenSemKeys.has(semKey)) {
            if (!cleanedDuplicateIds.has(d.id)) {
              cleanedDuplicateIds.add(d.id);
              dupIdsToDelete.push(d.id);
            }
          } else {
            seenSemKeys.set(semKey, d.id);
          }
          nextFsMap.set(d.id, notifItem);
        });
        activeStore.firestoreNotifications = nextFsMap;

        if (dupIdsToDelete.length > 0) {
          void Promise.all(
            dupIdsToDelete.slice(0, 25).map((dupId) =>
              deleteDoc(doc(db, 'notifications', dupId)).catch(() => {})
            )
          );
        }
      } else {
        // Real-time listener already populated firestoreNotifications; prune any post notifications from non-followed authors
        activeStore.firestoreNotifications.forEach((n, id) => {
          if (isPostNotificationItem(n)) {
            const authorUid = String(n.authorId || n.actorId || '').trim();
            if (!authorUid || authorUid === userId || !followingSet.has(authorUid)) {
              activeStore.firestoreNotifications.delete(id);
              unfollowedToCleanup.push(id);
            }
          }
        });
      }

      // Run one-time cleanup for unfollowed post notifications
      void cleanupUnfollowedPostNotifications(userId, followingSet, unfollowedToCleanup);

      saveLocalReadIds(userId, [
        ...activeStore.optimisticReadIds,
        ...activeStore.readAnnouncementIds,
      ]);
      activeStore.announcements = announcements;
      activeStore.loading = false;
      activeStore.initialized = true;
      emitStoreChange();
    } catch (err) {
      if (activeStore !== store) return;
      console.warn('[notificationService] syncUserNotificationsStore error:', err);
      activeStore.loading = false;
      activeStore.initialized = true;
      emitStoreChange();
    } finally {
      if (syncInFlight?.store === store) syncInFlight = null;
    }
  };

  const promise = doSync();
  syncInFlight = { store, promise };
  return promise;
}

function attachUserRealtimeStore(userId: string): void {
  if (!userId) {
    if (activeFirestoreUnsub) {
      activeFirestoreUnsub();
      activeFirestoreUnsub = null;
    }
    if (activePollTimer) {
      clearInterval(activePollTimer);
      activePollTimer = null;
    }
    activeStore = {
      userId: '',
      d1Notifications: new Map(),
      firestoreNotifications: new Map(),
      optimisticReadIds: new Set(),
      announcements: [],
      readAnnouncementIds: new Set(),
      followingIds: new Set(),
      followingLoaded: false,
      loading: false,
      initialized: false,
    };
    emitStoreChange();
    return;
  }

  if (activeStore.userId === userId) {
    return;
  }

  if (activeFirestoreUnsub) {
    activeFirestoreUnsub();
    activeFirestoreUnsub = null;
  }
  if (activePollTimer) {
    clearInterval(activePollTimer);
    activePollTimer = null;
  }

  const cachedReadIds = loadLocalReadIds(userId);
  activeStore = {
    userId,
    d1Notifications: new Map(),
    firestoreNotifications: new Map(),
    optimisticReadIds: new Set(cachedReadIds),
    announcements: [],
    readAnnouncementIds: new Set(cachedReadIds),
    followingIds: new Set(),
    followingLoaded: false,
    loading: true,
    initialized: false,
  };
  emitStoreChange();

  const store = activeStore;

  // Live Firestore listener for instant new-notification & read-state updates
  try {
    const qNotif = query(
      collection(db, 'notifications'),
      where('userId', '==', userId),
      limit(100)
    );
    activeFirestoreUnsub = onSnapshot(
      qNotif,
      (snap) => {
        if (activeStore !== store) return;
        const nextFsMap = new Map<string, AppNotification>();
        const seenSemKeys = new Map<string, string>();
        const dupIdsToDelete: string[] = [];
        const unfollowedIdsToDelete: string[] = [];

        snap.docs.forEach((d) => {
          const data = d.data();
          if (data?.announcementId === WELCOME_ANNOUNCEMENT_ID) return;
          const isRead = Boolean(data.read) || activeStore.optimisticReadIds.has(d.id);
          if (isRead) {
            activeStore.optimisticReadIds.add(d.id);
          }
          const actorMeta = extractNotificationActorMeta(data, d.id);
          const cleanTitle = sanitizeNotificationText(data.title, actorMeta.authorName);
          const cleanMsg = sanitizeNotificationText(data.message, actorMeta.authorName);
          const notifItem: AppNotification = {
            id: d.id,
            type: normalizeNotificationType(
              data.type,
              false,
              cleanTitle,
              cleanMsg,
              data.link,
              actorMeta.postId
            ),
            title: cleanTitle,
            message: cleanMsg,
            createdAt: data.createdAt || data.createdAtMs || null,
            read: isRead,
            isPinned: Boolean(data.isPinned),
            link: data.link || null,
            authorId: actorMeta.authorId,
            actorId: actorMeta.actorId,
            followerId: actorMeta.followerId,
            authorName: actorMeta.authorName,
            authorAvatar: actorMeta.authorAvatar,
            authorFrame: actorMeta.authorFrame,
            postId: actorMeta.postId,
            postSlug: data.postSlug,
            postType: data.postType,
            rawType: data.type ? String(data.type) : undefined,
            conversationId: data.conversationId || data.conversation_id || undefined,
            requestId: data.requestId || data.request_id || undefined,
            senderId: data.senderId || data.senderUid || actorMeta.authorId || undefined,
          };

          if (activeStore.followingLoaded && isPostNotificationItem(notifItem)) {
            const authorUid = String(notifItem.authorId || notifItem.actorId || '').trim();
            if (!authorUid || authorUid === userId || !activeStore.followingIds.has(authorUid)) {
              if (!cleanedUnfollowedNotifIds.has(d.id)) {
                cleanedUnfollowedNotifIds.add(d.id);
                unfollowedIdsToDelete.push(d.id);
              }
              return;
            }
          }

          const semKey = getSemanticDedupKey(notifItem);
          if (seenSemKeys.has(semKey)) {
            if (!cleanedDuplicateIds.has(d.id)) {
              cleanedDuplicateIds.add(d.id);
              dupIdsToDelete.push(d.id);
            }
          } else {
            seenSemKeys.set(semKey, d.id);
          }
          nextFsMap.set(d.id, notifItem);
        });
        activeStore.firestoreNotifications = nextFsMap;
        emitStoreChange();

        const allDeletes = [...dupIdsToDelete, ...unfollowedIdsToDelete];
        if (allDeletes.length > 0) {
          void Promise.all(
            allDeletes.slice(0, 25).map((delId) =>
              deleteDoc(doc(db, 'notifications', delId)).catch(() => {})
            )
          );
        }
      },
      () => {
        // Ignore Firestore listener permission/network error; D1 sync still runs
      }
    );
  } catch {
    // Ignore listener setup error
  }

  void syncUserNotificationsStore(userId);
  // Firestore onSnapshot already handles real-time updates; keep D1 fallback sync infrequent (10 min)
  activePollTimer = setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return;
    }
    if (activeStore === store) {
      void syncUserNotificationsStore(userId);
    }
  }, 10 * 60 * 1000);
}

/**
 * Subscribe to the complete NotificationStoreSnapshot (notifications list + unreadCount).
 * Both NotificationsPage and useUnreadNotificationsCount use this single source of truth.
 */
export function subscribeToNotificationStore(
  userId: string,
  onSnapshotChange: (snapshot: NotificationStoreSnapshot) => void
): () => void {
  if (!userId) {
    onSnapshotChange(getNotificationStoreSnapshot());
    return () => {};
  }

  attachUserRealtimeStore(userId);
  const subscriber = { userId, notify: onSnapshotChange };
  storeSubscribers.add(subscriber);
  onSnapshotChange(getNotificationStoreSnapshot(userId));

  return () => {
    storeSubscribers.delete(subscriber);
    if (![...storeSubscribers].some((entry) => entry.userId === activeStore.userId)) {
      attachUserRealtimeStore('');
    }
  };
}

export function teardownNotificationStore(): void {
  attachUserRealtimeStore('');
}

/**
 * Mark a single user notification as read with immediate optimistic update and persistence across all alias IDs.
 */
export async function markNotificationAsRead(
  notificationId: string,
  explicitUserId?: string
): Promise<void> {
  if (!notificationId) return;
  const store = activeStore;
  const userId = explicitUserId || store.userId || auth.currentUser?.uid || '';
  if (!userId || store.userId !== userId) return;

  if (notificationId === WELCOME_ANNOUNCEMENT_ID) {
    await markAnnouncementAsRead(userId, WELCOME_ANNOUNCEMENT_ID);
    return;
  }

  const prevD1Entry = store.d1Notifications.get(notificationId);
  const prevFsEntry = store.firestoreNotifications.get(notificationId);
  const targetPostId = prevD1Entry?.postId || prevFsEntry?.postId;
  const deterministicPostId =
    targetPostId && userId ? `post_${targetPostId}_follower_${userId}` : null;

  const allTargetIds = new Set<string>([notificationId]);
  if (deterministicPostId) allTargetIds.add(deterministicPostId);
  const aliases = dedupIdAliases.get(notificationId);
  if (aliases) {
    aliases.forEach((aid) => allTargetIds.add(aid));
  }

  // 1. Optimistic update immediately
  allTargetIds.forEach((id) => {
    store.optimisticReadIds.add(id);
    const d1Item = store.d1Notifications.get(id);
    if (d1Item) {
      store.d1Notifications.set(id, { ...d1Item, read: true });
    }
    const fsItem = store.firestoreNotifications.get(id);
    if (fsItem) {
      store.firestoreNotifications.set(id, { ...fsItem, read: true });
    }
  });
  saveLocalReadIds(userId, [
    ...store.optimisticReadIds,
    ...store.readAnnouncementIds,
  ]);
  emitStoreChange();

  // 2. Update database (D1 + Firestore) across all alias IDs
  const headers = await getOptionalBearerHeader();
  if (activeStore !== store) return;
  const d1Promises = userId
    ? Array.from(allTargetIds).map((id) =>
        fetch('/api/notifications/read', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...headers,
          },
          body: JSON.stringify({
            userId,
            notificationId: id,
          }),
        }).catch(() => {})
      )
    : [];

  const fsPromises = Array.from(allTargetIds).map((id) =>
    updateDoc(doc(db, 'notifications', id), {
      read: true,
      readAt: serverTimestamp(),
    }).catch(() => {})
  );

  await Promise.all([...d1Promises, ...fsPromises]);
}

/**
 * Mark a global announcement as read for a specific user with immediate optimistic update.
 */
export async function markAnnouncementAsRead(
  userId: string,
  announcementId: string
): Promise<void> {
  const store = activeStore;
  const effectiveUserId = userId || store.userId || auth.currentUser?.uid || '';
  if (!effectiveUserId || store.userId !== effectiveUserId || !announcementId) return;

  // 1. Optimistic update immediately
  store.readAnnouncementIds.add(announcementId);
  store.optimisticReadIds.add(announcementId);
  saveLocalReadIds(effectiveUserId, [
    ...store.optimisticReadIds,
    ...store.readAnnouncementIds,
  ]);
  emitStoreChange();

  // 2. Persist to D1 and Firestore
  const headers = await getOptionalBearerHeader();
  if (activeStore !== store) return;

  const d1Calls: Promise<unknown>[] = [
    fetch('/api/notifications/read', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({
        userId: effectiveUserId,
        notificationId: announcementId,
        isAnnouncement: true,
      }),
    }).catch(() => {}),
  ];

  if (announcementId === WELCOME_ANNOUNCEMENT_ID) {
    d1Calls.push(
      fetch('/api/announcements/welcome/read', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({ userId: effectiveUserId }),
      }).catch(() => {})
    );
  }

  const fsCall = setDoc(
    doc(db, 'users', effectiveUserId, 'readAnnouncements', announcementId),
    {
      readAt: serverTimestamp(),
    },
    { merge: true }
  ).catch(() => {});

  await Promise.all([...d1Calls, fsCall]);
}

/**
 * Mark all user notifications and all announcements as read with immediate optimistic update.
 */
export async function markAllNotificationsAsRead(
  userId: string,
  userNotifications?: AppNotification[],
  announcements?: AnnouncementItem[],
  historicalFirestoreIds: readonly string[] = []
): Promise<void> {
  const store = activeStore;
  const effectiveUserId = userId || store.userId || auth.currentUser?.uid || '';
  if (!effectiveUserId || store.userId !== effectiveUserId) return;

  const snapNow = buildSnapshot(store);
  const targetUserNotifs =
    userNotifications && userNotifications.length > 0
      ? userNotifications
      : snapNow.userNotifications;
  const targetAnnouncements =
    announcements && announcements.length > 0 ? announcements : store.announcements;

  // 1. Optimistic update immediately
  store.readAnnouncementIds.add(WELCOME_ANNOUNCEMENT_ID);
  store.optimisticReadIds.add(WELCOME_ANNOUNCEMENT_ID);

  for (const a of targetAnnouncements) {
    store.readAnnouncementIds.add(a.id);
    store.optimisticReadIds.add(a.id);
  }

  for (const n of snapNow.notifications) {
    store.optimisticReadIds.add(n.id);
    if (n.isAnnouncement || n.announcementId) {
      store.readAnnouncementIds.add(n.announcementId || n.id);
    }
  }

  historicalFirestoreIds.forEach((id) => store.optimisticReadIds.add(id));

  for (const n of targetUserNotifs) {
    store.optimisticReadIds.add(n.id);
  }

  store.d1Notifications.forEach((n, id) => {
    store.d1Notifications.set(id, { ...n, read: true });
    store.optimisticReadIds.add(id);
  });

  store.firestoreNotifications.forEach((n, id) => {
    store.firestoreNotifications.set(id, { ...n, read: true });
    store.optimisticReadIds.add(id);
  });

  saveLocalReadIds(effectiveUserId, [
    ...store.optimisticReadIds,
    ...store.readAnnouncementIds,
  ]);
  emitStoreChange();

  // 2. Persist to D1 and Firestore
  const headers = await getOptionalBearerHeader();
  if (activeStore !== store) return;

  const announcementIds = Array.from(
    new Set([
      WELCOME_ANNOUNCEMENT_ID,
      ...targetAnnouncements.map((a) => a.id),
      ...Array.from(store.readAnnouncementIds),
    ])
  );

  const d1ReadAllPromise = Promise.all([
    fetch('/api/notifications/read-all', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({
        userId: effectiveUserId,
        announcementIds,
      }),
    }).catch(() => {}),
    fetch('/api/announcements/welcome/read', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ userId: effectiveUserId }),
    }).catch(() => {}),
  ]).catch(() => {});

  const fsBatchPromise = (async () => {
    try {
      const batch = writeBatch(db);
      let ops = 0;

      const unreadFsIds = new Set<string>();
      targetUserNotifs
        .filter((n) => !n.isAnnouncement && n.id !== WELCOME_ANNOUNCEMENT_ID)
        .forEach((n) => unreadFsIds.add(n.id));
      store.firestoreNotifications.forEach((_n, id) => {
        unreadFsIds.add(id);
      });

      Array.from(unreadFsIds)
        .slice(0, 200)
        .forEach((id) => {
          if (store.firestoreNotifications.has(id)) {
            batch.update(doc(db, 'notifications', id), {
              read: true,
              readAt: serverTimestamp(),
            });
            ops++;
          }
        });

      announcementIds.slice(0, 100).forEach((annId) => {
        batch.set(
          doc(db, 'users', effectiveUserId, 'readAnnouncements', annId),
          { readAt: serverTimestamp() },
          { merge: true }
        );
        ops++;
      });

      if (ops > 0) {
        await batch.commit();
      }
    } catch {
      // Ignore Firestore batch error
    }
  })();

  // Historical rows are not part of the live listener's Firestore map. Write
  // them independently so a deleted row cannot undo read status for the others.
  const historicalIds = [...new Set(historicalFirestoreIds)].filter(
    (id) => !store.firestoreNotifications.has(id)
  );
  const fsHistoryPromise = (async () => {
    for (let offset = 0; offset < historicalIds.length; offset += 20) {
      if (activeStore !== store) return;
      await Promise.all(historicalIds.slice(offset, offset + 20).map((id) =>
        updateDoc(doc(db, 'notifications', id), { read: true, readAt: serverTimestamp() })
          .catch(() => {})
      ));
    }
  })();

  await Promise.all([d1ReadAllPromise, fsBatchPromise, fsHistoryPromise]);
}

/**
 * Fetches an older Firestore page to merge with the live notification store.
 */
export async function fetchUserNotificationsPage(params: {
  userId: string;
  pageSize?: number;
  lastDoc?: DocumentSnapshot | null;
}): Promise<{
  notifications: AppNotification[];
  lastDoc: DocumentSnapshot | null;
  hasMore: boolean;
}> {
  const { userId, pageSize = 20, lastDoc } = params;
  const store = activeStore;
  if (!userId || store.userId !== userId) {
    return { notifications: [], lastDoc: null, hasMore: false };
  }

  try {
    const q = query(
      collection(db, 'notifications'),
      where('userId', '==', userId),
      orderBy('createdAt', 'desc'),
      ...(lastDoc ? [startAfter(lastDoc)] : []),
      limit(pageSize + 1)
    );

    const snap = await getDocs(q);
    const followingSet = store.followingLoaded
      ? store.followingIds
      : await fetchCurrentUserFollowingSet(userId);
    if (activeStore !== store) return { notifications: [], lastDoc: null, hasMore: false };
    const pageDocs = snap.docs.slice(0, pageSize);
    const notifications: AppNotification[] = pageDocs
      .filter((d) => d.data()?.announcementId !== WELCOME_ANNOUNCEMENT_ID)
      .map((d) => {
        const data = d.data();
        const isRead = Boolean(data.read) || store.optimisticReadIds.has(d.id);
        const actorMeta = extractNotificationActorMeta(data, d.id);
        const cleanTitle = sanitizeNotificationText(data.title, actorMeta.authorName);
        const cleanMsg = sanitizeNotificationText(data.message, actorMeta.authorName);
        return {
          id: d.id,
          type: normalizeNotificationType(
            data.type,
            false,
            cleanTitle,
            cleanMsg,
            data.link,
            actorMeta.postId
          ),
          title: cleanTitle,
          message: cleanMsg,
          createdAt: data.createdAt || data.createdAtMs || null,
          read: isRead,
          isPinned: Boolean(data.isPinned),
          link: data.link || null,
          authorId: actorMeta.authorId,
          actorId: actorMeta.actorId,
          followerId: actorMeta.followerId,
          authorName: actorMeta.authorName,
          authorAvatar: actorMeta.authorAvatar,
          authorFrame: actorMeta.authorFrame,
          postId: actorMeta.postId,
          postSlug: data.postSlug,
          postType: data.postType,
          rawType: data.type ? String(data.type) : undefined,
          conversationId: data.conversationId || data.conversation_id || undefined,
          requestId: data.requestId || data.request_id || undefined,
          senderId: data.senderId || data.senderUid || actorMeta.authorId || undefined,
        };
      })
      .filter((n) => {
        if (isDedicatedChatNotification(n)) return false;
        if (isPostNotificationItem(n)) {
          const authorUid = String(n.authorId || n.actorId || '').trim();
          return Boolean(authorUid && authorUid !== userId && followingSet.has(authorUid));
        }
        return true;
      });

    // Advance from the raw page, even if every row was filtered out.
    const newLastDoc = pageDocs.at(-1) ?? null;
    const hasMore = snap.docs.length > pageSize;

    return { notifications, lastDoc: newLastDoc, hasMore };
  } catch (err: unknown) {
    if (activeStore !== store) return { notifications: [], lastDoc: null, hasMore: false };
    throw err;
  }
}

/**
 * Listener for the unread notifications count (for header bell, bottom mobile nav bell, menu sheet).
 * Derives count strictly from the single source of truth store (`notifications.filter(n => !n.read).length`).
 */
export function subscribeToUnreadNotifications(
  userId: string,
  onCountChange: (count: number) => void
): () => void {
  return subscribeToNotificationStore(userId, (snapshot) => {
    onCountChange(snapshot.unreadCount);
  });
}
