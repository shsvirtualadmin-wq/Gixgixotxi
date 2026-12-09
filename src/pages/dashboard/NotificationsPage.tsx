import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useProfileModal } from '@/contexts/ProfileModalContext';
import { BoardlyAvatar, resolveCosmeticItemId } from '@/components/ui/BoardlyAvatar';
import { ButtonLineLoader } from '@/components/ui/LineLoader';
import { AdSlot } from '@/components/AdSlot';
import {
  getPublicProfiles,
  getCachedPublicProfile,
  getCachedUidByName,
  resolvePublicProfileByName,
  type PublicProfile,
} from '@/services/publicProfileService';
import { fetchCommonsPostById } from '@/services/commonsService';
import { SUPER_ADMIN_UID, SUPER_ADMIN_NAME, isAdminAccount } from '@/constants/superAdmin';
import { BOARDLY_BOT_ACCOUNTS } from '@/config/botsConfig';
import {
  subscribeToNotificationStore,
  getNotificationStoreSnapshot,
  syncUserNotificationsStore,
  fetchUserNotificationsPage,
  markNotificationAsRead,
  markAnnouncementAsRead,
  markAllNotificationsAsRead,
  WELCOME_ANNOUNCEMENT_ID,
  toMillis,
  sanitizeNotificationText,
  normalizeNotificationType,
  type AppNotification,
} from '@/services/notificationService';
import { resolveNotificationDestination } from '@/utils/routes';
import {
  formatRelativeTimePkt,
  getPktDateGroupLabel,
  resolveCreatedAtMs,
  getNowMs,
} from '@/utils/dateFormat';
import type { DocumentSnapshot } from 'firebase/firestore';
import { useLanguage } from '@/contexts/LanguageContext';
import {
  deduplicateNotifications,
  computeNotificationFilterCounts,
  filterNotificationsByTab,
  resolveNotificationDisplayCategory,
  type NotificationDisplayCategory,
  type NotificationFilterTab,
} from '@/utils/notificationGrouping';

type FilterType = NotificationFilterTab;
type DateGroupKey = 'Today' | 'Yesterday' | 'Earlier';
type DisplayCategory = NotificationDisplayCategory;

const INITIAL_VISIBLE_COUNT = 20;
const BATCH_INCREMENT = 20;

/**
 * Formats timestamps consistently in PKT (Asia/Karachi) using the shared helper:
 * - Recent items (< 7 days): relative time ("Just now", "31m ago", "12h ago", "5d ago")
 * - Older items (>= 7 days): short date ("Oct 20")
 */
function formatNotificationTime(val: unknown): string {
  return formatRelativeTimePkt(val);
}

function isPinnedNotification(notif: AppNotification): boolean {
  return Boolean(
    notif.isPinned ||
      notif.id === WELCOME_ANNOUNCEMENT_ID ||
      notif.announcementId === WELCOME_ANNOUNCEMENT_ID
  );
}

/**
 * Groups notifications strictly by their real createdAt timestamp in Pakistan Standard Time (Asia/Karachi):
 * Today, Yesterday, and Earlier.
 */
function resolveDateGroup(notif: AppNotification): DateGroupKey {
  const { ms } = resolveCreatedAtMs(notif);
  if (!ms || ms <= 0) return 'Earlier';

  const nowMs = getNowMs();
  const baseGroup = getPktDateGroupLabel(ms, nowMs);
  if (baseGroup === 'Today' || baseGroup === 'Yesterday') {
    return baseGroup;
  }
  return 'Earlier';
}

function resolveDisplayCategory(notif: AppNotification): DisplayCategory {
  return resolveNotificationDisplayCategory(notif, normalizeNotificationType);
}

interface CachedPostAuthorMeta {
  authorUid?: string | null;
  authorName?: string;
  authorEquippedAvatar?: string | null;
  authorAvatar?: string | null;
  authorPhotoURL?: string | null;
  authorFrame?: string | null;
  authorRole?: string;
}

// Per-postId cache for notifications missing authorId on legacy notification rows
const postAuthorCache = new Map<string, CachedPostAuthorMeta>();
const inFlightPostLookups = new Map<string, Promise<CachedPostAuthorMeta | null>>();

function extractActorNameFromNotification(notif: AppNotification): string {
  if (notif.authorName && notif.authorName.trim()) {
    return notif.authorName.trim();
  }
  const rawTitle = String(notif.title || '').trim();
  const postMatch = rawTitle.match(/^(.+?)\s+posted:\s*/i);
  if (postMatch && postMatch[1]) {
    return postMatch[1].trim();
  }
  const followMatch = rawTitle.match(/^(.+?)\s+started following you/i);
  if (followMatch && followMatch[1]) {
    return followMatch[1].trim();
  }
  const newMsgMatch = rawTitle.match(/^New message from\s+(.+)$/i);
  if (newMsgMatch && newMsgMatch[1]) {
    return newMsgMatch[1].trim();
  }
  const msgReqMatch = rawTitle.match(/^(.+?)\s+sent you a message request/i);
  if (msgReqMatch && msgReqMatch[1]) {
    return msgReqMatch[1].trim();
  }
  const msgAccMatch = rawTitle.match(/^(.+?)\s+accepted your message request/i);
  if (msgAccMatch && msgAccMatch[1]) {
    return msgAccMatch[1].trim();
  }
  return '';
}

function extractPostIdFromNotification(notif: AppNotification): string {
  if (notif.postId && notif.postId.trim()) {
    return notif.postId.trim();
  }
  if (notif.id.startsWith('post_') && notif.id.includes('_follower_')) {
    const extracted = notif.id.slice('post_'.length, notif.id.lastIndexOf('_follower_'));
    if (extracted) return extracted;
  }
  return '';
}

function resolveDirectActorUid(notif: AppNotification): string {
  let uid =
    notif.senderId ||
    notif.authorId ||
    notif.actorId ||
    notif.followerId ||
    (notif as { authorUid?: string }).authorUid ||
    '';

  if (!uid && notif.id.startsWith('follow_')) {
    const parts = notif.id.split('_');
    if (parts.length >= 3 && parts[1]) {
      uid = parts[1];
    }
  }

  if (!uid) {
    const postId = extractPostIdFromNotification(notif);
    const cachedPost = postId ? postAuthorCache.get(postId) : undefined;
    if (cachedPost?.authorUid) {
      uid = cachedPost.authorUid;
    }
  }

  if (!uid) {
    const actorName = extractActorNameFromNotification(notif);
    if (actorName) {
      const lower = actorName.toLowerCase();
      if (
        lower === SUPER_ADMIN_NAME.toLowerCase() ||
        lower === 'shs virtual academy'
      ) {
        uid = SUPER_ADMIN_UID;
      } else {
        const bot = BOARDLY_BOT_ACCOUNTS.find(
          (b) =>
            b.displayName.toLowerCase() === lower ||
            (b.username && b.username.toLowerCase() === lower)
        );
        if (bot) {
          uid = bot.uid;
        } else {
          const cachedNameUid = getCachedUidByName(actorName);
          if (cachedNameUid) {
            uid = cachedNameUid;
          }
        }
      }
    }
  }

  return uid ? String(uid).trim() : '';
}

/**
 * Strips raw markdown / WhatsApp formatting characters (*bold*, **bold**, _italic_, ~strike~, # headings)
 * and raw URLs from preview text so cards stay clean and readable.
 */
function stripFormattingAndLinks(raw: string, preserveNewlines = false): string {
  if (!raw) return '';
  let text = sanitizeNotificationText(raw);

  // Convert markdown links [label](https://...) -> label
  text = text.replace(/\[([^\]]+)\]\((?:https?:\/\/|www\.)[^)]+\)/gi, '$1');

  // Remove standalone raw URLs
  text = text.replace(/https?:\/\/[^\s)]+/gi, '');
  text = text.replace(/\bwww\.[^\s)]+/gi, '');

  // Strip markdown/WhatsApp formatting markers while keeping inner text
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
  text = text.replace(/__([^_]+)__/g, '$1');
  text = text.replace(/\*([^*\n]+)\*/g, '$1');
  text = text.replace(/(^|\s)_([^_\n]+)_(?=\s|$|[.,!?:;])/g, '$1$2');
  text = text.replace(/~~([^~]+)~~/g, '$1');
  text = text.replace(/~([^~\n]+)~/g, '$1');
  text = text.replace(/`([^`]+)`/g, '$1');

  // Strip leading markdown heading or blockquote markers
  text = text.replace(/^\s*#{1,6}\s+/gm, '');
  text = text.replace(/^\s*>\s+/gm, '');

  // Strip stray leading/trailing asterisks or underscores
  text = text.replace(/^\*+|\*+$/g, '').trim();

  if (preserveNewlines) {
    return text
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Formats the notification heading and body preview cleanly, stripping markdown/URLs
 * and deduplicating repeated title prefixes.
 */
function formatHeadingAndPreview(notif: AppNotification): {
  heading: string;
  preview: string;
  expandedBody: string;
} {
  const rawTitle = sanitizeNotificationText(notif.title, notif.authorName);
  const rawMessage = sanitizeNotificationText(notif.message, notif.authorName);

  let heading = stripFormattingAndLinks(rawTitle, false);
  let preview = stripFormattingAndLinks(rawMessage, false);
  const expandedBody = stripFormattingAndLinks(rawMessage, true);

  if (!heading && preview) {
    heading = preview;
    preview = '';
  }

  const postedMatch = heading.match(/^(.+?\s+posted:\s*)(.+)$/i);
  const authorPrefix = postedMatch ? postedMatch[1] : '';
  const coreTitle = (postedMatch ? postedMatch[2] : heading).trim();

  if (coreTitle && preview) {
    const escapedCore = coreTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const prefixRegex = new RegExp(`^${escapedCore}(?:\\s*[:\\-–—.|!]+\\s*|\\s+|$)`, 'i');

    if (prefixRegex.test(preview)) {
      const remainder = preview.replace(prefixRegex, '').trim();

      if (coreTitle.split(/\s+/).length <= 1 && remainder.length > 0) {
        const firstSentenceMatch = remainder.match(
          /^([^.!?\n]{8,72})(?:[.!?]\s+|\s+-\s+|\s+—\s+|$)(.*)$/
        );
        if (firstSentenceMatch) {
          heading = `${authorPrefix}${coreTitle}: ${firstSentenceMatch[1].trim()}`;
          preview = (firstSentenceMatch[2] || '').trim();
        } else {
          const words = remainder.split(/\s+/);
          const titlePart = words.slice(0, 8).join(' ');
          const bodyPart = words.slice(8).join(' ');
          heading = `${authorPrefix}${coreTitle}: ${titlePart}`;
          preview = bodyPart;
        }
      } else {
        preview = remainder;
      }
    }
  }

  if (
    preview &&
    (preview.toLowerCase() === heading.toLowerCase() ||
      preview.toLowerCase() === coreTitle.toLowerCase())
  ) {
    preview = '';
  }

  return { heading, preview, expandedBody };
}

function TypeBadgeIcon({ category }: { category: DisplayCategory }) {
  if (category === 'announcement') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 11v3l12 5V6zM15 9a3 3 0 0 1 0 6" />
      </svg>
    );
  }
  if (category === 'reward') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 9h16v4H4zM6 13v8h12v-8M12 9v12M12 9c-3 0-4-4-1-4 2 0 1 4 1 4zm0 0c3 0 4-4 1-4-2 0-1 4-1 4z" />
      </svg>
    );
  }
  if (category === 'crew') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="9" cy="8" r="3" />
        <path d="M3 20a6 6 0 0 1 12 0M16 11a3 3 0 1 0 0-6M21 20a5 5 0 0 0-4-4.9" />
      </svg>
    );
  }
  if (category === 'follower') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="9" cy="8" r="3.2" />
        <path d="M3 20a6 6 0 0 1 12 0M19 8v6M16 11h6" />
      </svg>
    );
  }
  if (category === 'post') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6 3h9l3 3v15H6zM9 11h6M9 15h6" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2" />
    </svg>
  );
}

export function NotificationsPage() {
  const { user } = useAuth();
  return <NotificationsInbox key={user?.uid || ''} />;
}

function NotificationsInbox() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { openProfile } = useProfileModal();
  const { t, formatNumber } = useLanguage();

  const [filter, setFilter] = useState<FilterType>('all');
  const [storeSnapshot, setStoreSnapshot] = useState(() =>
    getNotificationStoreSnapshot(user?.uid)
  );
  const [extraNotifications, setExtraNotifications] = useState<AppNotification[]>([]);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => new Set());
  const [expandedAnnouncementIds, setExpandedAnnouncementIds] = useState<Set<string>>(
    () => new Set()
  );
  const [visibleCount, setVisibleCount] = useState<number>(INITIAL_VISIBLE_COUNT);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastDoc, setLastDoc] = useState<DocumentSnapshot | null>(null);
  const [hasMoreNotifications, setHasMoreNotifications] = useState(true);
  const paginationRef = useRef<symbol | null>(null);

  const touchStartRef = useRef<{ id: string; x: number; y: number } | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  // Subscribe to the single-source-of-truth notification store and clean up on unmount
  useEffect(() => {
    if (!user?.uid) {
      setStoreSnapshot(getNotificationStoreSnapshot(''));
      return;
    }

    const unsub = subscribeToNotificationStore(user.uid, (snap) => {
      setStoreSnapshot(snap);
    });

    return () => unsub();
  }, [user?.uid]);

  const handleRefresh = useCallback(async () => {
    if (!user?.uid) return;
    paginationRef.current = null;
    setLoadingMore(false);
    setLoadMoreFailed(false);
    setRefreshing(true);
    setError(null);
    try {
      await syncUserNotificationsStore(user.uid);
      setExtraNotifications([]);
      setLastDoc(null);
      setHasMoreNotifications(true);
      setVisibleCount(INITIAL_VISIBLE_COUNT);
    } catch {
      setError(t('notifications.refreshError'));
    } finally {
      setRefreshing(false);
    }
  }, [user?.uid, t]);

  const handleLoadMore = useCallback(async () => {
    if (!user?.uid || refreshing || paginationRef.current) return;
    const request = Symbol();
    paginationRef.current = request;
    setLoadMoreFailed(false);
    setLoadingMore(true);
    try {
      const res = await fetchUserNotificationsPage({
        userId: user.uid,
        pageSize: BATCH_INCREMENT,
        lastDoc,
      });
      if (paginationRef.current !== request) return;
      setExtraNotifications((prev) => {
        const existingIds = new Set(prev.map((n) => n.id));
        const merged = [...prev];
        for (const item of res.notifications) {
          if (!existingIds.has(item.id)) {
            merged.push(item);
            existingIds.add(item.id);
          }
        }
        return merged;
      });
      setLastDoc(res.lastDoc);
      setHasMoreNotifications(res.hasMore);
      setVisibleCount((prev) => prev + BATCH_INCREMENT);
    } catch {
      if (paginationRef.current === request) setLoadMoreFailed(true);
    } finally {
      if (paginationRef.current === request) {
        paginationRef.current = null;
        setLoadingMore(false);
      }
    }
  }, [user?.uid, refreshing, lastDoc]);

  const isNotificationFromFollowedAuthor = useCallback(
    (notif: AppNotification): boolean => {
      if (!storeSnapshot.followingLoaded || storeSnapshot.followingIds.size === 0) {
        return false;
      }
      const actorUid = resolveDirectActorUid(notif);
      if (!actorUid || (user?.uid && actorUid === user.uid)) {
        return false;
      }
      return storeSnapshot.followingIds.has(actorUid);
    },
    [storeSnapshot.followingLoaded, storeSnapshot.followingIds, user?.uid]
  );

  // Combine store notifications + extra paginated items, filter post notifications by currentUser.following,
  // semantically deduplicate identical notifications, and sort newest-first by real createdAt
  const { items: allNotifications, aliasMap: notificationAliasMap } = useMemo(() => {
    const eligible: AppNotification[] = [];

    for (const item of [...storeSnapshot.notifications, ...extraNotifications]) {
      if (!item || !item.id || dismissedIds.has(item.id)) continue;
      const cat = resolveDisplayCategory(item);
      if (cat === 'post' && !isNotificationFromFollowedAuthor(item)) {
        continue;
      }
      eligible.push(item);
    }

    return deduplicateNotifications(eligible, {
      userId: user?.uid,
      toMillisFn: toMillis,
      resolveCategory: resolveDisplayCategory,
    });
  }, [
    storeSnapshot.notifications,
    extraNotifications,
    dismissedIds,
    isNotificationFromFollowedAuthor,
    user?.uid,
  ]);

  // Per-UID cached actor profiles for follower and post notifications
  const [actorProfilesByUid, setActorProfilesByUid] = useState<Map<string, PublicProfile>>(
    () => new Map()
  );
  const [, setPostMetaVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;

    const uidsToFetch = new Set<string>();
    const postIdsToResolve = new Set<string>();
    const namesToResolve = new Set<string>();

    for (const notif of allNotifications) {
      const cat = resolveDisplayCategory(notif);
      if (cat !== 'follower' && cat !== 'post') continue;

      const actorUid = resolveDirectActorUid(notif);
      if (actorUid) {
        uidsToFetch.add(actorUid);
      } else {
        const postId = extractPostIdFromNotification(notif);
        if (cat === 'post' && postId && !postAuthorCache.has(postId)) {
          postIdsToResolve.add(postId);
        }
        const actorName = extractActorNameFromNotification(notif);
        if (actorName && !getCachedUidByName(actorName)) {
          namesToResolve.add(actorName);
        }
      }
    }

    if (uidsToFetch.size > 0) {
      void getPublicProfiles(Array.from(uidsToFetch)).then((fetchedMap) => {
        if (cancelled || fetchedMap.size === 0) return;
        setActorProfilesByUid((prev) => {
          let changed = false;
          const next = new Map(prev);
          fetchedMap.forEach((prof, uid) => {
            const existing = next.get(uid);
            if (
              !existing ||
              existing.equippedAvatar !== prof.equippedAvatar ||
              existing.avatarUrl !== prof.avatarUrl ||
              existing.photoURL !== prof.photoURL ||
              existing.equippedFrame !== prof.equippedFrame ||
              existing.displayName !== prof.displayName
            ) {
              next.set(uid, prof);
              changed = true;
            }
          });
          return changed ? next : prev;
        });
      });
    }

    if (postIdsToResolve.size > 0) {
      void Promise.all(
        Array.from(postIdsToResolve).map(async (postId) => {
          let promise = inFlightPostLookups.get(postId);
          if (!promise) {
            promise = fetchCommonsPostById(postId)
              .then((post) => {
                if (!post || post.isAnonymous) {
                  const emptyMeta: CachedPostAuthorMeta = { authorUid: null };
                  postAuthorCache.set(postId, emptyMeta);
                  return emptyMeta;
                }
                const postRecord = post as unknown as Record<string, unknown>;
                const meta: CachedPostAuthorMeta = {
                  authorUid: post.authorUid || null,
                  authorName: post.authorName || undefined,
                  authorEquippedAvatar:
                    (postRecord.authorEquippedAvatar as string | null) || null,
                  authorAvatar: post.authorAvatar || null,
                  authorPhotoURL: null,
                  authorFrame: (postRecord.authorFrame as string | null) || null,
                  authorRole: (postRecord.authorRole as string | undefined) || undefined,
                };
                postAuthorCache.set(postId, meta);
                return meta;
              })
              .catch(() => null)
              .finally(() => {
                inFlightPostLookups.delete(postId);
              });
            inFlightPostLookups.set(postId, promise);
          }
          return promise;
        })
      ).then((results) => {
        if (cancelled) return;
        const newlyDiscoveredUids = results
          .map((r) => r?.authorUid)
          .filter((u): u is string => Boolean(u));
        setPostMetaVersion((v) => v + 1);
        if (newlyDiscoveredUids.length > 0) {
          void getPublicProfiles(newlyDiscoveredUids).then((fetchedMap) => {
            if (cancelled || fetchedMap.size === 0) return;
            setActorProfilesByUid((prev) => {
              const next = new Map(prev);
              fetchedMap.forEach((prof, uid) => next.set(uid, prof));
              return next;
            });
          });
        }
      });
    }

    if (namesToResolve.size > 0) {
      void Promise.all(
        Array.from(namesToResolve).map((name) => resolvePublicProfileByName(name))
      ).then((profiles) => {
        if (cancelled) return;
        const validProfiles = profiles.filter((p): p is PublicProfile => Boolean(p && p.uid));
        if (validProfiles.length > 0) {
          setPostMetaVersion((v) => v + 1);
          setActorProfilesByUid((prev) => {
            const next = new Map(prev);
            for (const prof of validProfiles) {
              next.set(prof.uid, prof);
            }
            return next;
          });
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [allNotifications]);

  const filteredNotifications = useMemo(
    () => filterNotificationsByTab(allNotifications, filter, resolveDisplayCategory),
    [allNotifications, filter]
  );

  const displayedNotifications = useMemo(
    () => filteredNotifications.slice(0, visibleCount),
    [filteredNotifications, visibleCount]
  );

  // Reveal already loaded rows as the student scrolls. Fetch history only on
  // demand so a narrow filter cannot trigger a chain of requests.
  const hasHiddenRows = filteredNotifications.length > visibleCount;
  const canLoadMore = hasHiddenRows || Boolean(user?.uid && hasMoreNotifications);

  const revealMore = useCallback(() => {
    setVisibleCount((prev) => prev + BATCH_INCREMENT);
  }, []);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasHiddenRows || storeSnapshot.loading ||
        typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        observer.disconnect();
        revealMore();
      },
      { root: null, rootMargin: '260px 0px', threshold: 0.01 }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasHiddenRows, visibleCount, revealMore, storeSnapshot.loading]);

  // Group displayed notifications into Today, Yesterday, and Earlier
  const groupedNotifications = useMemo(() => {
    const groups: Record<DateGroupKey, AppNotification[]> = {
      Today: [],
      Yesterday: [],
      Earlier: [],
    };
    for (const item of displayedNotifications) {
      const groupKey = resolveDateGroup(item);
      groups[groupKey].push(item);
    }
    const order: DateGroupKey[] = ['Today', 'Yesterday', 'Earlier'];
    return order
      .filter((key) => groups[key].length > 0)
      .map((key) => ({
        label: key,
        items: groups[key].sort(
          (a, b) => toMillis(b.createdAt) - toMillis(a.createdAt)
        ),
      }));
  }, [displayedNotifications]);

  const unreadCount = useMemo(
    () => allNotifications.filter((n) => !n.read).length,
    [allNotifications]
  );

  const counts = useMemo(
    () => computeNotificationFilterCounts(allNotifications, resolveDisplayCategory),
    [allNotifications]
  );

  const handleMarkOneRead = useCallback(
    async (notif: AppNotification) => {
      if (notif.read || !user?.uid) return;

      const aliases = notificationAliasMap.get(notif.id) || new Set<string>([notif.id]);
      setExtraNotifications((prev) =>
        prev.map((n) => (aliases.has(n.id) ? { ...n, read: true } : n))
      );

      try {
        if (notif.isAnnouncement && notif.announcementId) {
          await markAnnouncementAsRead(user.uid, notif.announcementId);
        } else {
          await markNotificationAsRead(notif.id, user.uid);
        }
      } catch {
        // Optimistic update already applied
      }
    },
    [user?.uid, notificationAliasMap]
  );

  const handleNotificationTap = useCallback(
    async (notif: AppNotification) => {
      void handleMarkOneRead(notif);

      const category = resolveDisplayCategory(notif);

      // 1. Announcements expand/collapse in place
      if (category === 'announcement') {
        setExpandedAnnouncementIds((prev) => {
          const next = new Set(prev);
          if (next.has(notif.id)) {
            next.delete(notif.id);
          } else {
            next.add(notif.id);
          }
          return next;
        });
        return;
      }

      // 2. Follower notifications open that user's full profile
      if (category === 'follower') {
        let followerUid = notif.authorId || notif.actorId || notif.followerId || '';
        if (!followerUid && notif.id.startsWith('follow_')) {
          const parts = notif.id.split('_');
          if (parts.length >= 3) followerUid = parts[1];
        }
        if (followerUid) {
          openProfile(followerUid);
          return;
        }
      }

      // 3. Post, Message, Reward, Crew, and System notifications navigate to their target page
      const resolvedActorUid = resolveDirectActorUid(notif);
      const resolvedActorName = extractActorNameFromNotification(notif);
      const destination = resolveNotificationDestination({
        id: notif.id,
        type: notif.type,
        rawType: notif.rawType,
        title: notif.title,
        message: notif.message,
        link: notif.link,
        userId: user?.uid,
        authorId: resolvedActorUid || notif.authorId,
        actorId: notif.actorId || resolvedActorUid || notif.authorId,
        followerId: notif.followerId || resolvedActorUid || notif.authorId,
        senderId: notif.senderId || resolvedActorUid,
        authorName: resolvedActorName || notif.authorName,
        conversationId: notif.conversationId,
        requestId: notif.requestId,
        postId: notif.postId,
        postSlug: notif.postSlug,
        postTitle: notif.title,
        commentId: notif.commentId,
        isAnnouncement: notif.isAnnouncement,
        announcementId: notif.announcementId,
      });

      if (destination) {
        navigate(destination);
      }
    },
    [handleMarkOneRead, navigate, openProfile, user?.uid]
  );

  const handleMarkAllRead = useCallback(async () => {
    if (!user?.uid || unreadCount === 0) return;

    setExtraNotifications((prev) => prev.map((n) => ({ ...n, read: true })));

    try {
      await markAllNotificationsAsRead(
        user.uid,
        storeSnapshot.userNotifications,
        storeSnapshot.announcements,
        extraNotifications.filter((n) => !n.read).map((n) => n.id)
      );
    } catch {
      // Optimistic update already applied
    }
  }, [
    user?.uid,
    unreadCount,
    storeSnapshot.userNotifications,
    storeSnapshot.announcements,
    extraNotifications,
  ]);

  const handleTouchStart = useCallback((id: string, e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    touchStartRef.current = { id, x: touch.clientX, y: touch.clientY };
  }, []);

  const handleTouchEnd = useCallback(
    (notif: AppNotification, e: React.TouchEvent) => {
      const start = touchStartRef.current;
      touchStartRef.current = null;
      if (!start || start.id !== notif.id) return;
      const touch = e.changedTouches[0];
      if (!touch) return;

      const deltaX = touch.clientX - start.x;
      const deltaY = Math.abs(touch.clientY - start.y);

      if (deltaX < -85 && deltaY < 40) {
        if (!notif.read) {
          void handleMarkOneRead(notif);
        } else if (!isPinnedNotification(notif)) {
          const aliases = notificationAliasMap.get(notif.id) || new Set<string>([notif.id]);
          setDismissedIds((prev) => {
            const next = new Set(prev);
            aliases.forEach((aid) => next.add(aid));
            return next;
          });
        }
      }
    },
    [handleMarkOneRead, notificationAliasMap]
  );

  const isLoading = storeSnapshot.loading && !storeSnapshot.initialized;

  const dateGroupLabels: Record<DateGroupKey, string> = {
    Today: t('notifications.groupToday'),
    Yesterday: t('notifications.groupYesterday'),
    Earlier: t('notifications.groupEarlier'),
  };

  const filterChips = [
    { id: 'all', label: t('common.all'), count: counts.all },
    { id: 'following', label: t('notifications.tabFollowing'), count: counts.following },
    { id: 'announcements', label: t('notifications.tabAnnouncements'), count: counts.announcements },
    { id: 'rewards', label: t('nav.rewards'), count: counts.rewards },
    { id: 'system', label: t('notifications.tagSystem'), count: counts.system },
  ] as const;

  const getTagLabel = (category: DisplayCategory): string => {
    switch (category) {
      case 'post':
        return t('notifications.tagPost');
      case 'follower':
        return t('notifications.tagFollower');
      case 'announcement':
        return 'Announcement';
      case 'reward':
        return t('notifications.tagReward');
      case 'crew':
        return t('notifications.tagCrew');
      case 'system':
      default:
        return t('notifications.tagSystem');
    }
  };

  let runningIndex = 0;

  return (
    <div data-student-page="notifications" className="ntf-root">
      <div className="ntf-wrap">
        {/* Title Row */}
        <div className="ntf-ttl">
          <h1 className="ntf-d">{t('notifications.title')}</h1>
        </div>

        {/* Unread Pill + Mark All Read + Refresh */}
        <div className="ntf-ac">
          {unreadCount > 0 && (
            <span className="ntf-un ltr-nums">
              {t('notifications.unreadCount', { count: formatNumber(unreadCount) })}
            </span>
          )}
          <span className="ntf-sp" aria-hidden="true" />
          <button
            type="button"
            className="ntf-pb ntf-go"
            onClick={handleMarkAllRead}
            disabled={unreadCount === 0 || isLoading || loadingMore}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M2 12l5 5L17 7M12 16l1 1L22 7" />
            </svg>
            <span>{t('notifications.markAllRead')}</span>
          </button>
          <button
            type="button"
            className={`ntf-rb${refreshing ? ' ntf-spin' : ''}`}
            onClick={handleRefresh}
            disabled={refreshing || isLoading}
            aria-label={t('notifications.refresh')}
            title={t('notifications.refresh')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5" />
            </svg>
          </button>
        </div>

        {/* Horizontally Scrollable Filter Chips */}
        <div className="ntf-ch" role="tablist" aria-label={t('notifications.filtersAria')}>
          {filterChips.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`ntf-cp${active ? ' ntf-on' : ''}`}
                onClick={() => {
                  setFilter(tab.id);
                  setVisibleCount(INITIAL_VISIBLE_COUNT);
                }}
              >
                <span>{tab.label}</span>
                <em className="ltr-nums">{formatNumber(tab.count)}</em>
              </button>
            );
          })}
        </div>

        {/* Error state with Retry */}
        {error && !isLoading && (
          <div className="ntf-err" role="alert">
            <p>{error}</p>
            <button
              type="button"
              className="ntf-pb"
              onClick={handleRefresh}
              disabled={refreshing}
            >
              <span>{t('common.retry')}</span>
            </button>
          </div>
        )}

        {/* Loading skeleton cards */}
        {isLoading ? (
          <div className="ntf-list" aria-busy="true" aria-label={t('notifications.loadingAria')}>
            {[0, 1, 2, 3].map((n) => (
              <div key={n} className="ntf-card ntf-skel">
                <div className="ntf-av ntf-skel-av" />
                <div className="ntf-bd">
                  <div className="ntf-tp">
                    <span className="ntf-skel-bar ntf-skel-sm" />
                    <span className="ntf-skel-bar ntf-skel-xs" />
                  </div>
                  <div className="ntf-skel-bar ntf-skel-lg" />
                  <div className="ntf-skel-bar ntf-skel-md" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredNotifications.length === 0 ? (
          <div className="ntf-em">
            {filter === 'all'
              ? 'You’re all caught up.'
              : filter === 'following'
              ? t('notifications.emptyFollowing')
              : filter === 'announcements'
              ? t('notifications.emptyAnnouncements')
              : filter === 'rewards'
              ? t('notifications.emptyRewards')
              : t('notifications.emptySystem')}
          </div>
        ) : (
          <>
            {groupedNotifications.map((group) => (
              <section key={group.label} aria-label={dateGroupLabels[group.label]}>
                <div className="ntf-gl">{dateGroupLabels[group.label]}</div>
                <div className="ntf-list">
                  {group.items.map((notif) => {
                    const idx = runningIndex++;
                    const category = resolveDisplayCategory(notif);
                    const isAnnouncement = category === 'announcement';
                    const isExpanded =
                      isAnnouncement && expandedAnnouncementIds.has(notif.id);
                    const { heading, preview, expandedBody } =
                      formatHeadingAndPreview(notif);

                    const renderAvatar = () => {
                      if (category === 'follower' || category === 'post') {
                        const actorUid = resolveDirectActorUid(notif);
                        const actorProfile = actorUid
                          ? actorProfilesByUid.get(actorUid) ||
                            getCachedPublicProfile(actorUid)
                          : null;
                        const postId = extractPostIdFromNotification(notif);
                        const postMeta = postId ? postAuthorCache.get(postId) : undefined;
                        const extractedName = extractActorNameFromNotification(notif);

                        const resolvedActorName =
                          actorProfile?.displayName ||
                          postMeta?.authorName ||
                          notif.authorName ||
                          extractedName ||
                          heading ||
                          'B';

                        const resolvedEquippedAvatar =
                          resolveCosmeticItemId(actorProfile?.equipped?.avatar, 'avatar') ||
                          resolveCosmeticItemId(actorProfile?.equippedAvatar, 'avatar') ||
                          resolveCosmeticItemId(actorProfile?.avatar, 'avatar') ||
                          resolveCosmeticItemId(
                            postMeta?.authorEquippedAvatar || postMeta?.authorAvatar,
                            'avatar'
                          ) ||
                          resolveCosmeticItemId(notif.authorAvatar, 'avatar') ||
                          undefined;

                        const resolvedFrame =
                          actorProfile?.equipped?.frame ||
                          actorProfile?.equippedFrame ||
                          actorProfile?.frame ||
                          postMeta?.authorFrame ||
                          notif.authorFrame ||
                          undefined;

                        const isActorSuperAdmin = Boolean(
                          isAdminAccount(actorUid) ||
                            actorProfile?.role === 'admin' ||
                            actorProfile?.role === 'superadmin' ||
                            postMeta?.authorRole === 'admin' ||
                            postMeta?.authorRole === 'superadmin' ||
                            resolvedActorName.trim().toLowerCase() ===
                              SUPER_ADMIN_NAME.toLowerCase()
                        );

                        const initial = (
                          resolvedActorName.replace(/^@/, '').trim()[0] || 'B'
                        ).toUpperCase();

                        return (
                          <div
                            className={`ntf-av${resolvedEquippedAvatar ? ' ntf-av--img' : ''}`}
                          >
                            {resolvedEquippedAvatar ? (
                              <span className="ntf-av-clip">
                                <BoardlyAvatar
                                  uid={
                                    actorUid ||
                                    postMeta?.authorUid ||
                                    notif.authorId ||
                                    notif.actorId ||
                                    notif.followerId ||
                                    notif.id
                                  }
                                  equippedAvatar={resolvedEquippedAvatar}
                                  frame={resolvedFrame}
                                  name={resolvedActorName}
                                  isSuperAdmin={isActorSuperAdmin}
                                  preferExplicitProps
                                  size={48}
                                />
                              </span>
                            ) : (
                              <span aria-hidden="true">{initial}</span>
                            )}
                            <span className="ntf-tb" aria-hidden="true">
                              <TypeBadgeIcon category={category} />
                            </span>
                          </div>
                        );
                      }

                      const variantClass =
                        category === 'announcement'
                          ? ' ntf-av--a'
                          : category === 'reward' || category === 'crew'
                          ? ' ntf-av--g'
                          : ' ntf-av--s';
                      const letter =
                        category === 'announcement'
                          ? 'B'
                          : category === 'reward'
                          ? 'K'
                          : category === 'crew'
                          ? 'C'
                          : 'S';

                      return (
                        <div className={`ntf-av${variantClass}`}>
                          <span aria-hidden="true">{letter}</span>
                          <span className="ntf-tb" aria-hidden="true">
                            <TypeBadgeIcon category={category} />
                          </span>
                        </div>
                      );
                    };

                    const bodyText = isExpanded ? expandedBody : preview;

                    return (
                      <button
                        key={notif.id}
                        type="button"
                        onClick={() => handleNotificationTap(notif)}
                        onTouchStart={(e) => handleTouchStart(notif.id, e)}
                        onTouchEnd={(e) => handleTouchEnd(notif, e)}
                        aria-expanded={isAnnouncement ? isExpanded : undefined}
                        className={`ntf-card${notif.read ? ' ntf-rd' : ''}`}
                        style={{ '--i': Math.min(idx, 12) } as React.CSSProperties}
                      >
                        {renderAvatar()}

                        <div className="ntf-bd">
                          <div className="ntf-tp">
                            <span className="ntf-tg">{getTagLabel(category)}</span>
                            <span className="ntf-tm ltr-nums">
                              {formatNotificationTime(notif.createdAt)}
                            </span>
                            <b
                              className="ntf-dt"
                              aria-label={
                                notif.read
                                  ? t('notifications.read')
                                  : t('notifications.unread')
                              }
                            />
                          </div>
                          <h3>{heading}</h3>
                          {bodyText && (
                            <p className={isExpanded ? 'ntf-exp' : undefined}>{bodyText}</p>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}

          </>
        )}

        {!isLoading && canLoadMore && (
          <div ref={sentinelRef} className="ntf-more" aria-live="polite">
            <button
              type="button"
              className="ntf-pb"
              disabled={loadingMore || refreshing}
              onClick={hasHiddenRows ? revealMore : handleLoadMore}
            >
              {loadingMore
                ? <ButtonLineLoader label={t('common.loadingMore')} />
                : loadMoreFailed ? t('common.retry') : t('common.loadMore')}
            </button>
          </div>
        )}
        {loadMoreFailed && <div className="ntf-err" role="alert">{t('notifications.refreshError')}</div>}

        <AdSlot
          slotId="commons_feed"
          instanceKey="notifications-mobile"
          wrapperClassName="mt-4 lg:hidden"
        />
      </div>
    </div>
  );
}

export default NotificationsPage;
