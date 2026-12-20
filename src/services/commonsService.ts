import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { BOARDLY_BOT_ACCOUNTS } from '@/config/botsConfig';
import type { DailyPostQuotaStatus } from '@/config/postLimits';
import { getBearerToken, getStoredGuestSessionToken } from '@/lib/api';
import { auth, db } from '@/lib/firebase';
import { normalizePublicProfileDoc } from '@/services/publicProfileService';
import { trackStreak } from '@/services/boardlyStreakService';
import type {
  CommonsComment,
  CommonsFileAttachment,
  CommonsPost,
  CommonsPostType,
  CommonsUserPreview,
} from '@/types/commons';
import { resolveCreatedAtMs } from '@/utils/dateFormat';
import { serializeAuthorFieldsForContent } from '@/lib/userAvatarSerializer';
import { commonsCommentText, commonsViewerFlag } from '@/lib/commonsDisplay';

export type CommonsBackendMode = 'cloudflare-d1-r2' | 'preview-demo';

export interface FetchCommonsPostsParams {
  signal?: AbortSignal;
  feedTab?: string;
  sortBy?: 'newest' | 'trending' | 'top' | string;
  sort?: string;
  subject?: string;
  type?: string;
  target?: string;
  classLevel?: string;
  board?: string;
  searchQuery?: string;
  search?: string;
  q?: string;
  authorUid?: string;
  savedBy?: string;
  likedBy?: string;
  followingUids?: string[];
  pageSize?: number;
  limit?: number;
  lastDoc?: any;
  offset?: number;
  currentUid?: string | null;
  includeOwnAnonymous?: boolean;
}

export interface FetchCommonsPostsResult {
  posts: CommonsPost[];
  lastDoc: number | null;
  hasMore: boolean;
  backendMode?: CommonsBackendMode;
}

export class PostQuotaError extends Error {
  public readonly quota?: DailyPostQuotaStatus;

  constructor(message: string, quota?: DailyPostQuotaStatus) {
    super(message);
    this.name = 'PostQuotaError';
    this.quota = quota;
  }
}

const BOT_ACCOUNT_UIDS = new Set(
  BOARDLY_BOT_ACCOUNTS.map((b) => String(b.uid || '').trim().toLowerCase()).filter(Boolean)
);
const BOT_ACCOUNT_USERNAMES = new Set(
  BOARDLY_BOT_ACCOUNTS.map((b) => String(b.username || b.placeholderName || '').trim().toLowerCase()).filter(Boolean)
);

export function isAutomatedBotPost(post: Partial<CommonsPost> | null | undefined): boolean {
  if (!post || post.isAnonymous) return false;
  const role = String(post.authorRole || '').trim().toLowerCase();
  const customRole = String(post.authorCustomRole || '').trim().toLowerCase();
  const uid = String(post.authorUid || '').trim().toLowerCase();
  const name = String(post.authorName || '').trim().toLowerCase();
  if (role === 'bot' || customRole === 'bot') return true;
  if (uid.startsWith('bot_') || BOT_ACCOUNT_UIDS.has(uid)) return true;
  if (name && BOT_ACCOUNT_USERNAMES.has(name)) return true;
  return false;
}

const SESSION_FEED_CACHE_PREFIX = 'boardly_commons_feed_v1_';
const FEED_CACHE_TTL_MS = 60 * 1000;

interface CachedFeedSnapshot {
  posts: CommonsPost[];
  lastDoc: number | null;
  hasMore: boolean;
  backendMode?: CommonsBackendMode;
  timestamp: number;
}

const memoryFeedCache = new Map<string, CachedFeedSnapshot>();
const postByIdCache = new Map<string, { post: CommonsPost; timestamp: number }>();

// Shared like snapshot + pub/sub store
interface LikeSnapshotEntry {
  count: number;
  votedByUser: Map<string, boolean>;
}

const likeSnapshotStore = new Map<string, LikeSnapshotEntry>();
const postLikeListeners = new Map<
  string,
  Set<(ev: { count: number; userId?: string; voted?: boolean }) => void>
>();
const anyPostLikeListeners = new Set<
  (ev: { postId: string; count: number; userId?: string; voted?: boolean }) => void
>();

// Shared shareCount snapshot + pub/sub + stale-snapshot guard store
interface ShareSnapshotEntry {
  count: number;
  /** Monotonic floor for optimistic/confirmed writes so stale snapshots never overwrite it. */
  minFloor: number;
  pendingOptimistic: boolean;
  sharedByUser: Map<string, boolean>;
}

const shareSnapshotStore = new Map<string, ShareSnapshotEntry>();
const postShareListeners = new Map<
  string,
  Set<(ev: { shareCount: number; userId?: string; shared?: boolean }) => void>
>();
const firestoreShareDocUnsubs = new Map<string, { unsub: () => void; refs: number }>();
const inFlightShareWrites = new Set<string>();
const checkedUserShareDocs = new Set<string>();
const SHARED_POSTS_LS_PREFIX = 'boardly_shared_posts_v1_';

function readLocalSharedPostsSet(uid: string): Set<string> {
  if (typeof window === 'undefined' || !uid) return new Set();
  try {
    const raw = window.localStorage.getItem(`${SHARED_POSTS_LS_PREFIX}${uid}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function markLocalPostShared(uid: string, postId: string): void {
  if (typeof window === 'undefined' || !uid || !postId) return;
  try {
    const set = readLocalSharedPostsSet(uid);
    set.add(postId);
    const arr = Array.from(set).slice(-500);
    window.localStorage.setItem(`${SHARED_POSTS_LS_PREFIX}${uid}`, JSON.stringify(arr));
  } catch {
    // Ignore storage quota errors
  }
}

function unmarkLocalPostShared(uid: string, postId: string): void {
  if (typeof window === 'undefined' || !uid || !postId) return;
  try {
    const set = readLocalSharedPostsSet(uid);
    set.delete(postId);
    window.localStorage.setItem(`${SHARED_POSTS_LS_PREFIX}${uid}`, JSON.stringify(Array.from(set)));
  } catch {
    // Ignore storage quota errors
  }
}

// Coalesce status checks (voted / saved) per postId + userId
const userStatusCache = new Map<string, { voted: boolean; saved: boolean; timestamp: number }>();
const inFlightStatusRequests = new Map<string, Promise<{ voted: boolean; saved: boolean }>>();

function getEarlyPostsPromise(): Promise<any> | null {
  if (typeof window === 'undefined') return null;
  const w = window as Window & { __BOARDLY_EARLY_POSTS__?: Promise<any> | null };
  return w.__BOARDLY_EARLY_POSTS__ || null;
}

function clearEarlyPostsPromise(): void {
  if (typeof window === 'undefined') return;
  const w = window as Window & { __BOARDLY_EARLY_POSTS__?: Promise<any> | null };
  w.__BOARDLY_EARLY_POSTS__ = null;
}

async function buildAuthHeaders(includeJsonContentType = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (includeJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  const token = await getBearerToken(false).catch(() => null);
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const guestSession = getStoredGuestSessionToken();
  if (guestSession) {
    headers['X-Guest-Session'] = guestSession;
  }
  return headers;
}

function parseJsonArray<T = any>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function normalizeAttachments(rawFiles: unknown): CommonsFileAttachment[] {
  const arr = parseJsonArray<any>(rawFiles);
  return arr
    .filter((f) => f && typeof f === 'object')
    .map((f) => ({
      name: String(f.name || f.fileName || 'Attachment'),
      size: Number(f.size || 0),
      type: String(f.type || f.mimeType || 'application/octet-stream'),
      url: String(f.url || f.downloadUrl || f.r2Url || ''),
      r2Key: f.r2Key || f.key || undefined,
      downloadUrl: f.downloadUrl || undefined,
      storagePath: f.storagePath || undefined,
      thumbnailUrl: f.thumbnailUrl || undefined,
    }));
}

export function normalizeCloudflarePost(raw: any): CommonsPost {
  if (!raw || typeof raw !== 'object') {
    return {
      id: '',
      type: 'notes',
      title: '',
      description: '',
      subject: 'General',
      chapter: 'General',
      target: 'General',
      tags: [],
      files: [],
      isAnonymous: false,
      authorUid: null,
      authorName: 'Student',
      authorAvatar: null,
      upvotes: 0,
      commentCount: 0,
      saveCount: 0,
      reportCount: 0,
      shareCount: 0,
      isHidden: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  const isAnonymous = Boolean(raw.isAnonymous ?? raw.is_anonymous ?? raw.anonymous);
  const tags = parseJsonArray<string>(raw.tags ?? raw.tags_json).map((t) => String(t));
  const files = normalizeAttachments(raw.files ?? raw.files_json ?? raw.attachments);

  const createdRaw = raw.createdAt ?? raw.created_at ?? Date.now();
  const updatedRaw = raw.updatedAt ?? raw.updated_at ?? createdRaw;

  const authorUid = isAnonymous
    ? null
    : raw.authorUid ?? raw.author_uid ?? raw.authorId ?? raw.user_id ?? raw.uid ?? raw.author?.uid ?? null;

  const authorFields = serializeAuthorFieldsForContent({
    isAnonymous,
    anonymousAlias: String(raw.anonymousAlias ?? raw.anonymous_alias ?? 'Anonymous Student'),
    uid: authorUid,
    displayName: String(raw.authorName ?? raw.author_name ?? raw.author?.displayName ?? 'Student'),
    username: raw.authorUsername ?? raw.author_username ?? raw.author?.username ?? null,
    equippedAvatar:
      raw.authorEquippedAvatar ??
      raw.author_equipped_avatar ??
      raw.author?.equippedAvatar ??
      null,
    avatar: raw.authorAvatar ?? raw.author_avatar ?? raw.author?.avatar ?? null,
    avatarUrl:
      raw.authorAvatarUrl ??
      raw.avatar_url ??
      raw.author?.avatarUrl ??
      raw.author?.avatar_url ??
      raw.authorPhotoURL ??
      raw.author_photo_url ??
      null,
    frame: raw.authorFrame ?? raw.author_frame ?? raw.author?.frame ?? null,
    role: raw.authorRole ?? raw.author_role ?? raw.author?.role ?? 'student',
    customRole: raw.authorCustomRole ?? raw.author_custom_role ?? raw.author?.customRole ?? null,
    proBadge: raw.authorProBadge ?? raw.proBadge ?? raw.author?.proBadge ?? null,
    plusBadge: raw.authorPlusBadge ?? raw.plusBadge ?? raw.author?.plusBadge ?? null,
  });

  const normalized: CommonsPost & Record<string, any> = {
    ...raw,
    id: String(raw.id || ''),
    type: (raw.type || 'notes') as CommonsPostType,
    title: String(raw.title || ''),
    description: String(raw.description ?? raw.body ?? raw.content ?? ''),
    subject: String(raw.subject || 'General'),
    chapter: String(raw.chapter || 'General'),
    target: String(raw.target || 'General'),
    classLevel: raw.classLevel ?? raw.class_level ?? undefined,
    board: raw.board ?? undefined,
    tags,
    files,
    isAnonymous,
    ...authorFields,
    authorUsername: authorFields.authorUsername ?? undefined,
    authorAlias: raw.authorAlias ?? undefined,
    anonymousAlias: raw.anonymousAlias ?? raw.anonymous_alias ?? undefined,
    upvotes: Number(raw.upvotes ?? raw.likesCount ?? 0),
    commentCount: Number(raw.commentCount ?? raw.comment_count ?? 0),
    saveCount: Number(raw.saveCount ?? raw.save_count ?? 0),
    reportCount: Number(raw.reportCount ?? raw.report_count ?? 0),
    isHidden: Boolean(raw.isHidden ?? raw.is_hidden),
    isPinned: Boolean(raw.isPinned ?? raw.is_pinned),
    votedByMe: commonsViewerFlag(raw.votedByMe ?? raw.voted_by_me),
    savedByMe: commonsViewerFlag(raw.savedByMe ?? raw.saved_by_me),
    shareCount: Math.max(0, Number(raw.shareCount ?? raw.sharesCount ?? raw.shares_count ?? 0)),
    sharesCount: Math.max(0, Number(raw.shareCount ?? raw.sharesCount ?? raw.shares_count ?? 0)),
    createdAt: createdRaw,
    updatedAt: updatedRaw,
  };

  return normalized;
}

function getCreatedMs(post: CommonsPost): number {
  return resolveCreatedAtMs(post as any).ms ?? 0;
}

export function sortCommonsPosts(posts: CommonsPost[]): CommonsPost[] {
  if (!Array.isArray(posts) || posts.length <= 1) return [...(posts || [])];
  return [...posts].sort((a, b) => {
    const aPin = Boolean(a.isPinned);
    const bPin = Boolean(b.isPinned);
    if (aPin !== bPin) return bPin ? 1 : -1;
    return getCreatedMs(b) - getCreatedMs(a);
  });
}

function feedCacheKey(feedTab: string, currentUid?: string | null): string {
  return `${feedTab || 'all'}::${currentUid || 'anon'}`;
}

function syncPostIntoShareStore(post: CommonsPost): void {
  if (!post.id) return;
  const incoming = Math.max(0, Number(post.shareCount ?? post.sharesCount ?? 0));
  const existing = shareSnapshotStore.get(post.id);
  if (!existing) {
    shareSnapshotStore.set(post.id, {
      count: incoming,
      minFloor: incoming,
      pendingOptimistic: false,
      sharedByUser: new Map(),
    });
  } else {
    // Never overwrite a newer optimistic or confirmed count with a stale snapshot
    const next = Math.max(incoming, existing.minFloor, existing.count);
    existing.count = next;
    existing.minFloor = Math.max(existing.minFloor, next);
  }
  const latest = shareSnapshotStore.get(post.id);
  if (latest) {
    post.shareCount = latest.count;
    post.sharesCount = latest.count;
  }
}

function syncPostIntoLikeStore(post: CommonsPost, currentUid?: string | null): void {
  if (!post.id) return;
  syncPostIntoShareStore(post);
  const existing = likeSnapshotStore.get(post.id);
  const count = Math.max(0, Number(post.upvotes || 0));
  const serverVoted = post.votedByMe;
  if (!existing) {
    const votedByUser = new Map<string, boolean>();
    if (currentUid && typeof serverVoted === 'boolean') {
      votedByUser.set(currentUid, serverVoted);
    }
    likeSnapshotStore.set(post.id, { count, votedByUser });
  } else {
    existing.count = count;
    if (currentUid && typeof serverVoted === 'boolean') {
      existing.votedByUser.set(currentUid, serverVoted);
    }
  }
}

function updateFeedCaches(
  key: string,
  snapshot: Omit<CachedFeedSnapshot, 'timestamp'>
): void {
  const entry: CachedFeedSnapshot = {
    ...snapshot,
    timestamp: Date.now(),
  };
  memoryFeedCache.set(key, entry);
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(`${SESSION_FEED_CACHE_PREFIX}${key}`, JSON.stringify(entry));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getInitialCachedCommonsFeed(
  feedTab: string = 'all',
  currentUid?: string | null
): FetchCommonsPostsResult | null {
  const keysToCheck = [
    feedCacheKey(feedTab, currentUid),
    ...(currentUid ? [feedCacheKey(feedTab, null)] : []),
  ];

  for (const key of keysToCheck) {
    const mem = memoryFeedCache.get(key);
    if (mem && Date.now() - mem.timestamp < FEED_CACHE_TTL_MS) {
      return {
        posts: mem.posts,
        lastDoc: mem.lastDoc,
        hasMore: mem.hasMore,
        backendMode: mem.backendMode,
      };
    }

    try {
      if (typeof sessionStorage !== 'undefined') {
        const raw = sessionStorage.getItem(`${SESSION_FEED_CACHE_PREFIX}${key}`);
        if (raw) {
          const parsed = JSON.parse(raw) as CachedFeedSnapshot;
          if (parsed && Array.isArray(parsed.posts) && Date.now() - (parsed.timestamp || 0) < FEED_CACHE_TTL_MS) {
            memoryFeedCache.set(key, parsed);
            return {
              posts: parsed.posts,
              lastDoc: parsed.lastDoc,
              hasMore: parsed.hasMore,
              backendMode: parsed.backendMode,
            };
          }
        }
      }
    } catch {
      // Ignore parse/storage errors
    }
  }

  return null;
}

export function invalidateCommonsPostsCache(): void {
  memoryFeedCache.clear();
  postByIdCache.clear();
  userStatusCache.clear();
  clearEarlyPostsPromise();
  try {
    if (typeof sessionStorage !== 'undefined') {
      const toRemove: string[] = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(SESSION_FEED_CACHE_PREFIX)) {
          toRemove.push(k);
        }
      }
      toRemove.forEach((k) => sessionStorage.removeItem(k));
    }
  } catch {
    // Ignore storage errors
  }
}

export async function fetchCommonsPosts(
  params: FetchCommonsPostsParams = {}
): Promise<FetchCommonsPostsResult> {
  const feedTab = (params.feedTab || 'all').toLowerCase();
  const sort = params.sort || params.sortBy || (feedTab === 'trending' ? 'trending' : 'newest');
  const pageSize = Math.min(100, Math.max(1, Number(params.pageSize || params.limit || 20)));
  const offset =
    typeof params.offset === 'number'
      ? Math.max(0, params.offset)
      : typeof params.lastDoc === 'number'
      ? Math.max(0, params.lastDoc)
      : 0;
  const search = (params.searchQuery || params.search || params.q || '').trim();

  const isDefaultAllFirstPage =
    feedTab === 'all' &&
    sort === 'newest' &&
    offset === 0 &&
    !params.subject &&
    !params.type &&
    !params.target &&
    !params.classLevel &&
    !params.board &&
    !search &&
    !params.authorUid &&
    !params.savedBy &&
    !params.likedBy &&
    (!params.followingUids || params.followingUids.length === 0);

  // Consume early pre-fetched posts from index.html only if it succeeded with actual posts
  let data: any = null;
  const earlyPromise = isDefaultAllFirstPage && !params.currentUid ? getEarlyPostsPromise() : null;
  if (earlyPromise) {
    clearEarlyPostsPromise();
    try {
      const earlyData = await earlyPromise;
      if (
        earlyData &&
        earlyData.success !== false &&
        Array.isArray(earlyData.posts) &&
        earlyData.posts.length > 0
      ) {
        data = earlyData;
      }
    } catch {
      // Fall through to standard fetch
    }
  }

  if (!data) {
    const qs = new URLSearchParams();
    qs.set('limit', String(pageSize));
    qs.set('offset', String(offset));
    qs.set('sort', String(sort));
    if (params.feedTab) qs.set('feedTab', params.feedTab);
    if (params.subject && params.subject !== 'all') qs.set('subject', params.subject);
    if (params.type && params.type !== 'all') qs.set('type', params.type);
    if (params.target && params.target !== 'all') qs.set('target', params.target);
    if (params.classLevel && params.classLevel !== 'all') qs.set('classLevel', params.classLevel);
    if (params.board && params.board !== 'all') qs.set('board', params.board);
    if (search) qs.set('search', search);
    if (params.authorUid) qs.set('authorUid', params.authorUid);
    if (params.includeOwnAnonymous) qs.set('includeOwnAnonymous', 'true');
    if (params.savedBy) qs.set('savedBy', params.savedBy);
    if (params.likedBy) qs.set('likedBy', params.likedBy);
    if (params.followingUids && params.followingUids.length > 0) {
      qs.set('followingUids', params.followingUids.join(','));
    }
    if (params.currentUid) qs.set('currentUid', params.currentUid);

    const headers = await buildAuthHeaders(false);
    if (params.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const resp = await fetch(`/api/posts?${qs.toString()}`, {
      signal: params.signal,
      method: 'GET',
      headers,
      credentials: 'include',
    });

    if (!resp.ok) {
      const errBody = await resp.json().catch(() => ({}));
      if (feedTab === 'material' && [401, 403].includes(resp.status)) throw new Error('Study material access denied. Check your sign-in and retry.');
      throw new Error(errBody?.error || `Failed to load posts (HTTP ${resp.status})`);
    }
    data = await resp.json();
    if (data?.success === false || !Array.isArray(data?.posts)) {
      throw new Error(data?.error || 'Unexpected response while loading posts. Please retry.');
    }
  }

  const rawPosts = data.posts;
  const normalizedAll: CommonsPost[] = rawPosts.map((p: any) => {
    const normalized = normalizeCloudflarePost(p);
    if (feedTab === 'material') return normalized;
    syncPostIntoLikeStore(normalized, params.currentUid);
    if (normalized.id) {
      postByIdCache.set(normalized.id, { post: normalized, timestamp: Date.now() });
    }
    return normalized;
  });
  const posts: CommonsPost[] = params.authorUid
    ? normalizedAll
    : normalizedAll.filter((p) => !isAutomatedBotPost(p));

  const hasMore = Boolean(data?.hasMore) && (feedTab !== 'material' || rawPosts.length > 0);
  const nextOffset =
    typeof data?.nextOffset === 'number'
      ? data.nextOffset
      : hasMore
      ? offset + rawPosts.length
      : null;
  const backendMode: CommonsBackendMode =
    data?.backendMode === 'preview-demo' ? 'preview-demo' : 'cloudflare-d1-r2';

  if (isDefaultAllFirstPage && posts.length > 0) {
    updateFeedCaches(feedCacheKey('all', params.currentUid), {
      posts,
      lastDoc: nextOffset,
      hasMore,
      backendMode,
    });
  }

  return {
    posts,
    lastDoc: nextOffset,
    hasMore,
    backendMode,
  };
}

export async function fetchCommonsPostById(postIdOrSlug: string, signal?: AbortSignal): Promise<CommonsPost | null> {
  const cleanId = String(postIdOrSlug || '').trim();
  if (!cleanId) return null;

  const headers = await buildAuthHeaders(false);
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  const resp = await fetch(`/api/posts/${encodeURIComponent(cleanId)}`, {
    signal,
    method: 'GET',
    headers,
    credentials: 'include',
  });

  if (resp.status === 404) {
    return null;
  }
  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({}));
    throw new Error(errBody?.error || 'Could not load post');
  }

  const data = await resp.json();
  const rawPost = data?.post || data;
  if (!rawPost || !rawPost.id) return null;

  const normalized = normalizeCloudflarePost(rawPost);
  syncPostIntoLikeStore(normalized);
  postByIdCache.set(normalized.id, { post: normalized, timestamp: Date.now() });
  return normalized;
}

export async function fetchUserSavedPosts(uid: string): Promise<CommonsPost[]> {
  if (!uid) return [];
  const res = await fetchCommonsPosts({
    savedBy: uid,
    pageSize: 100,
    currentUid: uid,
  });
  return res.posts;
}

export interface CreateCommonsPostParams {
  postId?: string;
  id?: string;
  currentUser?: {
    uid?: string;
    email?: string | null;
    displayName?: string | null;
    photoURL?: string | null;
    equippedAvatar?: string | null;
    frame?: string | null;
    avatarUrl?: string | null;
    role?: string | null;
    customRole?: string | null;
  } | null;
  type: CommonsPostType | string;
  title: string;
  description: string;
  subject: string;
  chapter?: string;
  target?: string;
  classLevel?: string;
  board?: string;
  tags?: string[];
  files?: CommonsFileAttachment[];
  isAnonymous?: boolean;
  isPinned?: boolean;
}

export async function createCommonsPost(
  params: CreateCommonsPostParams
): Promise<{ postId: string; post: CommonsPost; quota?: DailyPostQuotaStatus }> {
  const headers = await buildAuthHeaders(true);
  const u = params.currentUser || undefined;

  const payload = {
    id: params.postId || params.id,
    type: params.type,
    title: params.title,
    description: params.description,
    subject: params.subject,
    chapter: params.chapter || 'General',
    target: params.target || 'General',
    classLevel: params.classLevel,
    board: params.board,
    tags: Array.isArray(params.tags) ? params.tags : [],
    files: Array.isArray(params.files) ? params.files : [],
    isAnonymous: Boolean(params.isAnonymous),
    isPinned: Boolean(params.isPinned),
    authorName: u?.displayName || undefined,
    authorAvatar: u?.equippedAvatar || u?.avatarUrl || undefined,
    authorEquippedAvatar: u?.equippedAvatar || u?.avatarUrl || undefined,
    authorFrame: u?.frame || undefined,
    authorRole: u?.role || undefined,
    authorCustomRole: u?.customRole || undefined,
  };

  const quotaOwnerUid = auth.currentUser?.uid;
  const resp = await fetch('/api/posts', {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify(payload),
  });

  const data = await resp.json().catch(() => ({}));
  if (resp.status === 429 || data?.code === 'DAILY_POST_LIMIT_REACHED') {
    throw new PostQuotaError(
      data?.error || 'Daily post limit reached.',
      data?.quota as DailyPostQuotaStatus | undefined
    );
  }
  if (!resp.ok || data?.success === false) {
    throw new Error(data?.error || 'Failed to publish post.');
  }

  if (!payload.isAnonymous && data?.postId) {
    void import('./profileLevelService').then(({ checkProfileLevelAward }) => checkProfileLevelAward()).catch(() => {});
  }

  const post = normalizeCloudflarePost(data?.post || { ...payload, id: data?.postId });
  const finalPostId = String(data?.postId || post.id);
  invalidateCommonsPostsCache();
  if (data?.quota && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('boardly:post-quota-updated', { detail: { uid: quotaOwnerUid, quota: data.quota } }));
  }

  // Track daily "Share a note" streak task only after the post publish succeeds
  try {
    void trackStreak('note', finalPostId).catch(() => {});
  } catch {
    // Streak tracking must never block or break posting
  }

  return {
    postId: finalPostId,
    post,
    quota: data?.quota,
  };
}

export async function deleteCommonsPost(
  postId: string,
  _uid?: string,
  _isAdmin?: boolean
): Promise<void> {
  if (!postId) return;
  const headers = await buildAuthHeaders(true);
  const resp = await fetch(`/api/posts/${encodeURIComponent(postId)}`, {
    method: 'DELETE',
    headers,
    credentials: 'include',
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data?.success === false) {
    throw new Error(data?.error || 'Failed to delete post.');
  }
  invalidateCommonsPostsCache();
}

function normalizeComment(raw: any, fallbackPostId: string): CommonsComment {
  const isAnonymous = Boolean(raw?.isAnonymous ?? raw?.is_anonymous);
  const authorUid = isAnonymous
    ? null
    : raw?.authorUid ?? raw?.author_uid ?? raw?.uid ?? raw?.author?.uid ?? null;

  const authorFields = serializeAuthorFieldsForContent({
    isAnonymous,
    anonymousAlias: String(raw?.anonymousAlias ?? raw?.anonymous_alias ?? 'Anonymous Student'),
    uid: authorUid,
    displayName: String(raw?.authorName ?? raw?.author_name ?? raw?.author?.displayName ?? 'Student'),
    username: raw?.authorUsername ?? raw?.author_username ?? raw?.author?.username ?? null,
    equippedAvatar:
      raw?.authorEquippedAvatar ??
      raw?.author_equipped_avatar ??
      raw?.author?.equippedAvatar ??
      null,
    avatar: raw?.authorAvatar ?? raw?.author_avatar ?? raw?.author?.avatar ?? null,
    avatarUrl:
      raw?.authorAvatarUrl ??
      raw?.avatar_url ??
      raw?.author?.avatarUrl ??
      raw?.author?.avatar_url ??
      raw?.authorPhotoURL ??
      raw?.author_photo_url ??
      null,
    frame: raw?.authorFrame ?? raw?.author_frame ?? raw?.author?.frame ?? null,
    role: raw?.authorRole ?? raw?.author_role ?? raw?.author?.role ?? 'student',
    customRole: raw?.authorCustomRole ?? raw?.author_custom_role ?? raw?.author?.customRole ?? null,
    proBadge: raw?.authorProBadge ?? raw?.proBadge ?? raw?.author?.proBadge ?? null,
    plusBadge: raw?.authorPlusBadge ?? raw?.plusBadge ?? raw?.author?.plusBadge ?? null,
  });

  return {
    id: String(raw?.id || ''),
    postId: String(raw?.postId ?? raw?.post_id ?? fallbackPostId),
    uid: authorUid,
    ...authorFields,
    authorUid,
    authorName: authorFields.authorName,
    authorAvatar: authorFields.authorAvatar,
    authorUsername: authorFields.authorUsername ?? undefined,
    anonymousAlias: raw?.anonymousAlias ?? raw?.anonymous_alias ?? undefined,
    isAnonymous,
    text: commonsCommentText(raw?.text, raw?.body, raw?.content),
    createdAt: raw?.createdAt ?? raw?.created_at ?? new Date().toISOString(),
    likesCount: Number(raw?.likesCount ?? raw?.likes_count ?? 0),
  };
}

export async function fetchPostComments(postId: string): Promise<CommonsComment[]> {
  if (!postId) return [];
  const headers = await buildAuthHeaders(false);
  const resp = await fetch(`/api/posts/${encodeURIComponent(postId)}/comments`, {
    method: 'GET',
    headers,
    credentials: 'include',
  });
  const data = await resp.json().catch(() => null);
  if (!resp.ok || data?.success === false || !Array.isArray(data?.comments)) {
    throw new Error(data?.error || `Failed to load comments (HTTP ${resp.status})`);
  }
  return data.comments.map((c: any) => normalizeComment(c, postId));
}

export interface AddPostCommentParams {
  postId: string;
  text?: string;
  body?: string;
  isAnonymous?: boolean;
  postType?: string;
  postAuthorUid?: string | null;
  author?: {
    uid?: string;
    displayName?: string | null;
    photoURL?: string | null;
    equippedAvatar?: string | null;
    frame?: string | null;
    avatarUrl?: string | null;
  } | null;
  user?: {
    uid?: string;
    displayName?: string | null;
    photoURL?: string | null;
    equippedAvatar?: string | null;
    frame?: string | null;
    avatarUrl?: string | null;
  } | null;
}

export function shouldTrackDoubtComment(
  post: {
    type?: string | null;
    authorUid?: string | null;
    uid?: string | null;
    user_id?: string | null;
    isOwnPost?: boolean;
  } | null | undefined,
  currentUid: string | null | undefined
): boolean {
  if (!post || !currentUid) return false;
  if (String(post.type || '').trim().toLowerCase() !== 'doubt') return false;
  if (post.isOwnPost) return false;
  const authorUid = post.authorUid || post.uid || post.user_id || null;
  if (!authorUid || authorUid === currentUid) return false;
  return true;
}

function findCachedCommonsPost(postId: string): CommonsPost | null {
  const cachedById = postByIdCache.get(postId);
  if (cachedById?.post) return cachedById.post;
  for (const feed of memoryFeedCache.values()) {
    const match = feed.posts.find((p) => p.id === postId);
    if (match) return match;
  }
  return null;
}

export async function addPostComment(params: AddPostCommentParams): Promise<CommonsComment> {
  const actor = params.author || params.user || null;
  const text = String(params.text ?? params.body ?? '').trim();
  const headers = await buildAuthHeaders(true);

  const resp = await fetch(`/api/posts/${encodeURIComponent(params.postId)}/comments`, {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify({
      text,
      isAnonymous: Boolean(params.isAnonymous),
      authorName: actor?.displayName || undefined,
      authorAvatar: actor?.equippedAvatar || actor?.avatarUrl || undefined,
      authorEquippedAvatar: actor?.equippedAvatar || actor?.avatarUrl || undefined,
      authorFrame: actor?.frame || undefined,
    }),
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data?.success === false) {
    throw new Error(data?.error || 'Failed to add comment.');
  }

  const comment = normalizeComment(data?.comment || data, params.postId);

  // Track daily "Answer a doubt" streak task only after comment succeeds,
  // and ONLY when commenting on someone else's Doubt post.
  try {
    const currentUid = actor?.uid || auth.currentUser?.uid || null;
    if (currentUid) {
      const explicitPost =
        params.postType !== undefined
          ? { type: params.postType, authorUid: params.postAuthorUid ?? null }
          : null;
      const resolvedPost = explicitPost || findCachedCommonsPost(params.postId);
      const commentItemId = comment.id || `${params.postId}:${comment.createdAt}`;
      if (resolvedPost) {
        if (shouldTrackDoubtComment(resolvedPost, currentUid)) {
          void trackStreak('doubt', commentItemId).catch(() => {});
        }
      } else {
        void fetchCommonsPostById(params.postId)
          .then((fetched) => {
            if (shouldTrackDoubtComment(fetched, currentUid)) {
              return trackStreak('doubt', commentItemId);
            }
            return undefined;
          })
          .catch(() => {});
      }
    }
  } catch {
    // Streak tracking must never block or break commenting
  }

  return comment;
}

function emitLikeUpdate(postId: string, count: number, userId?: string, voted?: boolean): void {
  const listeners = postLikeListeners.get(postId);
  if (listeners) {
    listeners.forEach((fn) => {
      try {
        fn({ count, userId, voted });
      } catch {
        // Ignore listener errors
      }
    });
  }
  anyPostLikeListeners.forEach((fn) => {
    try {
      fn({ postId, count, userId, voted });
    } catch {
      // Ignore listener errors
    }
  });
}

export function getPostLikeSnapshot(
  postId: string,
  fallbackCount: number,
  userId?: string | null
): { count: number; voted: boolean; hasKnownVote: boolean } {
  const entry = likeSnapshotStore.get(postId);
  if (!entry) {
    return {
      count: Math.max(0, Number(fallbackCount || 0)),
      voted: false,
      hasKnownVote: false,
    };
  }
  const hasKnownVote = Boolean(userId && entry.votedByUser.has(userId));
  return {
    count: entry.count,
    voted: userId ? Boolean(entry.votedByUser.get(userId)) : false,
    hasKnownVote,
  };
}

export function subscribePostLike(
  postId: string,
  listener: (ev: { count: number; userId?: string; voted?: boolean }) => void
): () => void {
  if (!postId) return () => {};
  let set = postLikeListeners.get(postId);
  if (!set) {
    set = new Set();
    postLikeListeners.set(postId, set);
  }
  set.add(listener);
  return () => {
    const current = postLikeListeners.get(postId);
    if (current) {
      current.delete(listener);
      if (current.size === 0) {
        postLikeListeners.delete(postId);
      }
    }
  };
}

export function subscribeAnyPostLike(
  listener: (ev: { postId: string; count: number; userId?: string; voted?: boolean }) => void
): () => void {
  anyPostLikeListeners.add(listener);
  return () => {
    anyPostLikeListeners.delete(listener);
  };
}

function emitShareUpdate(postId: string, shareCount: number, userId?: string, shared?: boolean): void {
  // Keep in-memory feed & postById caches synchronized so reopening a post never flashes 0
  const cachedPost = postByIdCache.get(postId);
  if (cachedPost?.post) {
    cachedPost.post.shareCount = shareCount;
    cachedPost.post.sharesCount = shareCount;
  }
  for (const feed of memoryFeedCache.values()) {
    for (const p of feed.posts) {
      if (p.id === postId) {
        p.shareCount = shareCount;
        p.sharesCount = shareCount;
      }
    }
  }

  const listeners = postShareListeners.get(postId);
  if (listeners) {
    listeners.forEach((fn) => {
      try {
        fn({ shareCount, userId, shared });
      } catch {
        // Ignore listener errors
      }
    });
  }
}

function ensureShareStoreEntry(postId: string, fallbackCount: number = 0): ShareSnapshotEntry {
  const safeFallback = Math.max(0, Number(fallbackCount || 0));
  let entry = shareSnapshotStore.get(postId);
  if (!entry) {
    entry = {
      count: safeFallback,
      minFloor: safeFallback,
      pendingOptimistic: false,
      sharedByUser: new Map(),
    };
    shareSnapshotStore.set(postId, entry);
  } else if (safeFallback > entry.count && !entry.pendingOptimistic) {
    entry.count = Math.max(safeFallback, entry.minFloor);
    entry.minFloor = Math.max(entry.minFloor, entry.count);
  }
  return entry;
}

export function getPostShareSnapshot(
  postId: string,
  fallbackCount: number = 0,
  userId?: string | null
): { shareCount: number; hasShared: boolean } {
  if (!postId) {
    return { shareCount: Math.max(0, Number(fallbackCount || 0)), hasShared: false };
  }
  const entry = ensureShareStoreEntry(postId, fallbackCount);
  let hasShared = false;
  if (userId) {
    if (entry.sharedByUser.has(userId)) {
      hasShared = Boolean(entry.sharedByUser.get(userId));
    } else if (readLocalSharedPostsSet(userId).has(postId)) {
      hasShared = true;
      entry.sharedByUser.set(userId, true);
    }
  }
  return {
    shareCount: Math.max(entry.count, entry.minFloor),
    hasShared,
  };
}

/**
 * Subscribes to live shareCount updates for a post (both local optimistic writes and Firestore onSnapshot).
 * Stale snapshots with a lower shareCount NEVER overwrite an optimistic or confirmed increment.
 */
export function subscribePostShare(
  postId: string,
  fallbackCount: number,
  userId: string | null | undefined,
  listener: (ev: { shareCount: number; userId?: string; shared?: boolean }) => void
): () => void {
  if (!postId) return () => {};
  const entry = ensureShareStoreEntry(postId, fallbackCount);

  let set = postShareListeners.get(postId);
  if (!set) {
    set = new Set();
    postShareListeners.set(postId, set);
  }
  set.add(listener);

  // Attach one shared Firestore onSnapshot listener per postId so feed + open-post view stay in sync
  const existingSub = firestoreShareDocUnsubs.get(postId);
  if (existingSub) {
    existingSub.refs += 1;
  } else {
    try {
      const postRef = doc(db, 'commonsPosts', postId);
      const unsub = onSnapshot(
        postRef,
        (snap) => {
          if (!snap.exists()) return;
          const data = snap.data() as Record<string, any> | undefined;
          const serverCount = Math.max(0, Number(data?.shareCount ?? 0));
          const curr = ensureShareStoreEntry(postId, serverCount);
          // Stale-snapshot protection: never decrease below our optimistic/confirmed floor
          if (serverCount < curr.minFloor || (curr.pendingOptimistic && serverCount <= curr.count)) {
            return;
          }
          if (serverCount !== curr.count || serverCount > curr.minFloor) {
            curr.count = Math.max(serverCount, curr.minFloor);
            curr.minFloor = Math.max(curr.minFloor, curr.count);
            emitShareUpdate(postId, curr.count);
          }
        },
        () => {
          // Non-fatal: keep local/D1 shareCount if Firestore snapshot is unavailable
        }
      );
      firestoreShareDocUnsubs.set(postId, { unsub, refs: 1 });
    } catch {
      // Non-fatal if Firestore is unavailable in test environment
    }
  }

  // Hydrate per-user share receipt once per session so cross-device shares are respected
  if (userId && !userId.startsWith('guest_')) {
    const checkKey = `${userId}:${postId}`;
    if (!checkedUserShareDocs.has(checkKey)) {
      checkedUserShareDocs.add(checkKey);
      void getDoc(doc(db, 'commonsPosts', postId, 'shares', userId))
        .then((snap) => {
          if (snap.exists()) {
            entry.sharedByUser.set(userId, true);
            markLocalPostShared(userId, postId);
            emitShareUpdate(postId, Math.max(entry.count, entry.minFloor), userId, true);
          }
        })
        .catch(() => {
          // Non-fatal
        });
    }
  }

  return () => {
    const current = postShareListeners.get(postId);
    if (current) {
      current.delete(listener);
      if (current.size === 0) {
        postShareListeners.delete(postId);
      }
    }
    const sub = firestoreShareDocUnsubs.get(postId);
    if (sub) {
      sub.refs -= 1;
      if (sub.refs <= 0) {
        try {
          sub.unsub();
        } catch {
          // Ignore unsubscribe errors
        }
        firestoreShareDocUnsubs.delete(postId);
      }
    }
  };
}

/**
 * Increments a post's single canonical `shareCount` field in Firestore using `increment(1)`,
 * counting at most ONE share per signed-in user per post.
 * Applies an optimistic update immediately and shields it from stale snapshots.
 */
export async function recordPostShare(
  postId: string,
  userId?: string | null,
  fallbackCount: number = 0
): Promise<{ incremented: boolean; shareCount: number; alreadyShared: boolean }> {
  const cleanPostId = String(postId || '').trim();
  const cleanUid = String(userId || auth.currentUser?.uid || '').trim();
  const entry = ensureShareStoreEntry(cleanPostId, fallbackCount);
  const currentCount = Math.max(entry.count, entry.minFloor);

  // Only signed-in (non-guest) users can persist a share increment in Firestore
  if (!cleanPostId || !cleanUid || cleanUid.startsWith('guest_')) {
    return { incremented: false, shareCount: currentCount, alreadyShared: false };
  }

  const writeKey = `${cleanUid}:${cleanPostId}`;
  const alreadyKnownShared =
    entry.sharedByUser.get(cleanUid) === true ||
    readLocalSharedPostsSet(cleanUid).has(cleanPostId);

  if (alreadyKnownShared || inFlightShareWrites.has(writeKey)) {
    entry.sharedByUser.set(cleanUid, true);
    return { incremented: false, shareCount: currentCount, alreadyShared: true };
  }

  // Apply optimistic increment immediately and raise the floor so stale snapshots cannot overwrite it
  inFlightShareWrites.add(writeKey);
  const prevCount = entry.count;
  const prevFloor = entry.minFloor;
  const optimisticCount = currentCount + 1;
  entry.count = optimisticCount;
  entry.minFloor = optimisticCount;
  entry.pendingOptimistic = true;
  entry.sharedByUser.set(cleanUid, true);
  markLocalPostShared(cleanUid, cleanPostId);
  emitShareUpdate(cleanPostId, optimisticCount, cleanUid, true);

  try {
    const postRef = doc(db, 'commonsPosts', cleanPostId);
    const shareReceiptRef = doc(db, 'commonsPosts', cleanPostId, 'shares', cleanUid);

    const [postSnap, shareSnap] = await Promise.all([
      getDoc(postRef).catch(() => null),
      getDoc(shareReceiptRef).catch(() => null),
    ]);

    if (shareSnap && shareSnap.exists()) {
      // User already shared this post on another device/session — reconcile without double counting
      const serverCount = Math.max(0, Number((postSnap?.data() as any)?.shareCount ?? 0));
      const reconciled = Math.max(serverCount, prevCount);
      entry.pendingOptimistic = false;
      entry.count = reconciled;
      entry.minFloor = reconciled;
      entry.sharedByUser.set(cleanUid, true);
      markLocalPostShared(cleanUid, cleanPostId);
      emitShareUpdate(cleanPostId, reconciled, cleanUid, true);
      return { incremented: false, shareCount: reconciled, alreadyShared: true };
    }

    const batch = writeBatch(db);
    batch.set(shareReceiptRef, {
      uid: cleanUid,
      postId: cleanPostId,
      createdAt: serverTimestamp(),
    });
    if (postSnap && postSnap.exists()) {
      batch.update(postRef, { shareCount: increment(1) });
    } else {
      batch.set(postRef, { shareCount: 1 });
    }
    await batch.commit();

    const confirmedCount = Math.max(
      optimisticCount,
      (postSnap?.exists() ? Math.max(0, Number((postSnap.data() as any)?.shareCount ?? 0)) : 0) + 1
    );
    entry.pendingOptimistic = false;
    entry.count = confirmedCount;
    entry.minFloor = Math.max(entry.minFloor, confirmedCount);
    emitShareUpdate(cleanPostId, confirmedCount, cleanUid, true);

    // Best-effort sync to D1 posts table so server-rendered / D1 feed queries also reflect shareCount
    void buildAuthHeaders(false)
      .then((headers) =>
        fetch(`/api/posts/${encodeURIComponent(cleanPostId)}/share`, {
          method: 'POST',
          headers,
          credentials: 'include',
        })
      )
      .catch(() => {});

    return { incremented: true, shareCount: confirmedCount, alreadyShared: false };
  } catch (err: any) {
    entry.pendingOptimistic = false;
    // If Firestore rejected because share doc already existed (race condition), keep shared=true and roll back extra +1
    const code = String(err?.code || '').toLowerCase();
    if (code.includes('already-exists')) {
      entry.count = prevCount;
      entry.minFloor = prevFloor;
      entry.sharedByUser.set(cleanUid, true);
      emitShareUpdate(cleanPostId, prevCount, cleanUid, true);
      return { incremented: false, shareCount: prevCount, alreadyShared: true };
    }
    // Roll back optimistic state cleanly on genuine network/permission error
    entry.count = prevCount;
    entry.minFloor = prevFloor;
    entry.sharedByUser.set(cleanUid, false);
    unmarkLocalPostShared(cleanUid, cleanPostId);
    emitShareUpdate(cleanPostId, prevCount, cleanUid, false);
    return { incremented: false, shareCount: prevCount, alreadyShared: false };
  } finally {
    inFlightShareWrites.delete(writeKey);
  }
}

export async function togglePostVote(
  postId: string,
  userId: string
): Promise<{ voted: boolean; newCount: number }> {
  const headers = await buildAuthHeaders(true);
  const resp = await fetch(`/api/posts/${encodeURIComponent(postId)}/like`, {
    method: 'POST',
    headers,
    credentials: 'include',
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data?.success === false) {
    throw new Error(data?.error || 'Failed to update like.');
  }

  const voted = Boolean(data?.voted ?? data?.upvoted);
  const newCount = Math.max(0, Number(data?.newCount ?? data?.upvotesCount ?? data?.likesCount ?? 0));

  let entry = likeSnapshotStore.get(postId);
  if (!entry) {
    entry = { count: newCount, votedByUser: new Map() };
    likeSnapshotStore.set(postId, entry);
  } else {
    entry.count = newCount;
  }
  if (userId) {
    entry.votedByUser.set(userId, voted);
    const statusKey = `${userId}:${postId}`;
    const prevStatus = userStatusCache.get(statusKey);
    userStatusCache.set(statusKey, {
      voted,
      saved: prevStatus?.saved ?? false,
      timestamp: Date.now(),
    });
  }

  emitLikeUpdate(postId, newCount, userId, voted);
  return { voted, newCount };
}

export async function toggleSavePost(
  postId: string,
  userId: string
): Promise<{ saved: boolean }> {
  const headers = await buildAuthHeaders(true);
  const resp = await fetch(`/api/posts/${encodeURIComponent(postId)}/save`, {
    method: 'POST',
    headers,
    credentials: 'include',
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data?.success === false) {
    throw new Error(data?.error || 'Failed to save post.');
  }

  const saved = Boolean(data?.saved);
  if (userId) {
    const statusKey = `${userId}:${postId}`;
    const prevStatus = userStatusCache.get(statusKey);
    userStatusCache.set(statusKey, {
      voted: prevStatus?.voted ?? false,
      saved,
      timestamp: Date.now(),
    });
  }
  return { saved };
}

async function fetchUserPostStatus(
  postId: string,
  userId: string
): Promise<{ voted: boolean; saved: boolean }> {
  if (!postId || !userId) return { voted: false, saved: false };
  const key = `${userId}:${postId}`;
  const cached = userStatusCache.get(key);
  if (cached && Date.now() - cached.timestamp < 30_000) {
    return { voted: cached.voted, saved: cached.saved };
  }

  const existing = inFlightStatusRequests.get(key);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const headers = await buildAuthHeaders(false);
      const resp = await fetch(
        `/api/posts/${encodeURIComponent(postId)}/status?userId=${encodeURIComponent(userId)}`,
        {
          method: 'GET',
          headers,
          credentials: 'include',
        }
      );
      if (!resp.ok) return { voted: false, saved: false };
      const data = await resp.json().catch(() => ({}));
      const result = {
        voted: Boolean(data?.voted),
        saved: Boolean(data?.saved),
      };
      userStatusCache.set(key, { ...result, timestamp: Date.now() });

      const likeEntry = likeSnapshotStore.get(postId);
      if (likeEntry) {
        likeEntry.votedByUser.set(userId, result.voted);
      }
      return result;
    } catch {
      return { voted: false, saved: false };
    } finally {
      inFlightStatusRequests.delete(key);
    }
  })();

  inFlightStatusRequests.set(key, promise);
  return promise;
}

export async function checkUserVoted(postId: string, userId: string): Promise<boolean> {
  const status = await fetchUserPostStatus(postId, userId);
  return status.voted;
}

export async function checkUserSaved(postId: string, userId: string): Promise<boolean> {
  const status = await fetchUserPostStatus(postId, userId);
  return status.saved;
}

export async function reportCommonsPost(params: {
  postId: string;
  reporterUid: string;
  reason: string;
  details?: string;
}): Promise<void> {
  const headers = await buildAuthHeaders(true);
  const resp = await fetch(`/api/posts/${encodeURIComponent(params.postId)}/report`, {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify({
      reporterUid: params.reporterUid,
      reason: params.reason,
      details: params.details || '',
    }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data?.success === false) {
    throw new Error(data?.error || 'Could not submit report.');
  }
}

export async function searchPeople(queryStr: string): Promise<CommonsUserPreview[]> {
  const trimmed = String(queryStr || '').trim().replace(/^@+/, '');
  if (trimmed.length < 2) return [];
  const lower = trimmed.toLowerCase();

  const resultsByUid = new Map<string, CommonsUserPreview>();

  // 1. Query D1 username resolution & Firestore publicProfiles in parallel (real student accounts only)
  const [d1Res, pubSnap] = await Promise.all([
    fetch(`/api/auth/resolve-profiles?username=${encodeURIComponent(lower)}`, {
      headers: { Accept: 'application/json' },
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
    getDocs(query(collection(db, 'publicProfiles'), limit(150))).catch(() => null),
  ]);

  if (d1Res?.ok && d1Res?.profile?.uid) {
    const p = d1Res.profile;
    const norm = normalizePublicProfileDoc(String(p.uid), p, p, null);
    resultsByUid.set(norm.uid, {
      uid: norm.uid,
      displayName: norm.displayName || norm.username || 'Student',
      username: norm.username ?? undefined,
      role: norm.role,
      customRole: norm.customRole ?? undefined,
      isSuperAdmin: norm.role === 'superadmin',
      shortId: norm.shortId,
      avatarUrl: norm.avatarUrl,
      equippedAvatar: norm.equippedAvatar,
      frame: norm.frame,
      bio: norm.bio,
      proBadge: norm.proBadge ?? null,
      plusBadge: norm.plusBadge ?? null,
    });
  }

  if (pubSnap) {
    pubSnap.docs.forEach((docSnap) => {
      const data = docSnap.data();
      const uid = docSnap.id;
      const norm = normalizePublicProfileDoc(uid, data, data, null);
      const hay = `${norm.displayName || ''} ${norm.username || ''} ${norm.shortId || ''}`.toLowerCase();
      if (hay.includes(lower)) {
        resultsByUid.set(uid, {
          uid,
          displayName: norm.displayName || norm.username || 'Student',
          username: norm.username ?? undefined,
          role: norm.role,
          customRole: norm.customRole ?? undefined,
          isSuperAdmin: norm.role === 'superadmin',
          shortId: norm.shortId,
          avatarUrl: norm.avatarUrl,
          equippedAvatar: norm.equippedAvatar,
          frame: norm.frame,
          targetUniversity: norm.targetUniversity ?? undefined,
          streak: norm.stats?.streak,
          bio: norm.bio,
          followersCount: norm.followersCount,
          followingCount: norm.followingCount,
          proBadge: norm.proBadge ?? null,
          plusBadge: norm.plusBadge ?? null,
        });
      }
    });
  }

  return Array.from(resultsByUid.values()).slice(0, 25);
}

export async function fetchDailyPostQuota(
  _plan?: string
): Promise<Partial<DailyPostQuotaStatus>> {
  const headers = await buildAuthHeaders(false);
  const resp = await fetch('/api/posts/limit', {
    method: 'GET',
    headers,
    credentials: 'include',
  });
  if (!resp.ok) {
    throw new Error('Failed to fetch daily post limit.');
  }
  const data = await resp.json().catch(() => ({}));
  return data as Partial<DailyPostQuotaStatus>;
}
