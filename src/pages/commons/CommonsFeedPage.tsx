import { Fragment, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  Search,
  BookOpen,
  RefreshCw,
  Shield,
  AlertTriangle,
  ArrowUp,
  Image as ImageIcon,
  Paperclip,
  HelpCircle,
  EyeOff,
  Compass,
  FolderOpen,
  Bell,
} from 'lucide-react';
import { useUserProfile } from '@/hooks/useUserProfile';
import { useAuth } from '@/contexts/AuthContext';
import { useAuthGate } from '@/contexts/AuthGateContext';
import { CommonsPostCard } from '@/components/commons/CommonsPostCard';
import { PostingWizardModal } from '@/components/commons/PostingWizardModal';
import { CommonsCommentsDrawer } from '@/components/commons/CommonsCommentsDrawer';
import { CommonsReportModal } from '@/components/commons/CommonsReportModal';
import { CommonsSearchModal } from '@/components/commons/CommonsSearchModal';
import { PageMeta } from '@/components/ui/PageMeta';
import { FeedPostSkeletonList, FeedPostSkeletonCard } from '@/components/ui/Skeleton';
import {
  fetchCommonsPosts,
  getInitialCachedCommonsFeed,
  deleteCommonsPost,
  sortCommonsPosts,
  fetchCommonsPostById,
  fetchUserSavedPosts,
} from '@/services/commonsService';
import {
  AiMentorFeedRow,
  isAiMentorRowDismissedForSession,
} from '@/components/commons/AiMentorFeedRow';
import {
  detectPostSubject,
  normalizeFilterToSubjectTheme,
  type PostSubjectTheme,
} from '@/utils/subjectDetector';
import { getCachedFollowingIds, getFollowingIds } from '@/services/followService';
import type { CommonsPost, CommonsPostType } from '@/types/commons';
import { Link, useSearchParams, useLocation, useParams, useNavigate } from 'react-router-dom';
import { useProfileModal } from '@/contexts/ProfileModalContext';
import { BoardlyAvatar } from '@/components/ui/BoardlyAvatar';
import { useUnreadNotificationsCount } from '@/hooks/useUnreadNotificationsCount';
import { buildEntitySlug } from '@/utils/privacy';
import { getDisplayName } from '@/utils/displayName';
import { AdSlot } from '@/components/AdSlot';
import { useAdsConfig } from '@/services/adsConfigService';
import { useLanguage } from '@/contexts/LanguageContext';
import { getPageScrollY, scrollPageToTop, subscribePageScroll } from '@/utils/scrollContainer';

// Per-tab feed keys for isolated All / Trending / Following / Saved state
type FeedTabKey = 'all' | 'trending' | 'following' | 'saved';

function inferDominantFeedSubject(
  filterSlug: string,
  recentPosts: CommonsPost[]
): PostSubjectTheme {
  const fromFilter = normalizeFilterToSubjectTheme(filterSlug);
  if (fromFilter !== 'unknown') return fromFilter;
  const counts = new Map<PostSubjectTheme, number>();
  for (const p of recentPosts) {
    const subj = detectPostSubject(p);
    if (subj !== 'unknown') {
      counts.set(subj, (counts.get(subj) || 0) + 1);
    }
  }
  let best: PostSubjectTheme = 'unknown';
  let bestCount = 0;
  counts.forEach((c, k) => {
    if (c > bestCount) {
      best = k;
      bestCount = c;
    }
  });
  return best;
}

function rankTrendingPosts(list: CommonsPost[]): CommonsPost[] {
  if (list.length <= 1) return [...list];
  const now = Date.now();
  return [...list].sort((a, b) => {
    if (a.isPinned && !b.isPinned) return -1;
    if (!a.isPinned && b.isPinned) return 1;
    const rawACreated = (a as any).createdAt;
    const rawBCreated = (b as any).createdAt;
    const aCreated =
      typeof rawACreated === 'number'
        ? rawACreated
        : typeof rawACreated?.toMillis === 'function'
        ? rawACreated.toMillis()
        : typeof rawACreated === 'string'
        ? Date.parse(rawACreated) || 0
        : 0;
    const bCreated =
      typeof rawBCreated === 'number'
        ? rawBCreated
        : typeof rawBCreated?.toMillis === 'function'
        ? rawBCreated.toMillis()
        : typeof rawBCreated === 'string'
        ? Date.parse(rawBCreated) || 0
        : 0;
    const aAgeDays = Math.max(0, (now - aCreated) / (24 * 60 * 60 * 1000));
    const bAgeDays = Math.max(0, (now - bCreated) / (24 * 60 * 60 * 1000));
    const aScore =
      (a.upvotes || 0) * 3 + (a.commentCount || 0) * 2 + Math.max(0, 14 - aAgeDays) * 0.25;
    const bScore =
      (b.upvotes || 0) * 3 + (b.commentCount || 0) * 2 + Math.max(0, 14 - bAgeDays) * 0.25;
    if (Math.abs(bScore - aScore) > 0.01) return bScore - aScore;
    return bCreated - aCreated;
  });
}

const SUBJECT_FILTERS = [
  { slug: 'all', label: 'All Subjects' },
  { slug: 'mathematics', label: 'Mathematics' },
  { slug: 'physics', label: 'Physics' },
  { slug: 'chemistry', label: 'Chemistry' },
  { slug: 'biology', label: 'Biology' },
  { slug: 'english', label: 'English' },
  { slug: 'computer', label: 'Computer Science' },
];

export function CommonsFeedPage({ initialCompose = false }: { initialCompose?: boolean }) {
  const { t, isRtl } = useLanguage();
  const { user, profile, loading: profileLoading } = useUserProfile();
  const { isAdmin, isGuest, authStatus } = useAuth();
  const { requireAuth } = useAuthGate();
  const { openProfile } = useProfileModal();
  const location = useLocation();
  const navigate = useNavigate();
  const { subject: routeSubject } = useParams<{ subject?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const isPublicRoute = location.pathname.startsWith('/commons');
  const baseCommonsPath = location.pathname.startsWith('/dashboard/commons')
    ? '/dashboard/commons'
    : '/commons';

  const isGuestOrAnon = Boolean(!user || isGuest || user.uid.startsWith('guest_'));

  // Derive URL Feed Tab ("all" | "trending" | "following" | "saved") and keep synchronous state so tab switches happen in the same render
  const urlFeedTab: FeedTabKey =
    location.pathname.endsWith('/trending') || searchParams.get('tab') === 'trending'
      ? 'trending'
      : location.pathname.endsWith('/following') || searchParams.get('tab') === 'following'
      ? 'following'
      : location.pathname.endsWith('/saved') || searchParams.get('tab') === 'saved'
      ? 'saved'
      : 'all';

  const [feedTab, setFeedTabState] = useState<FeedTabKey>(urlFeedTab);
  useEffect(() => {
    setFeedTabState(urlFeedTab);
  }, [urlFeedTab]);

  // Support legacy/query-based shared links (/commons?post=<id>) by redirecting to the canonical post detail page
  useEffect(() => {
    const sharedPostId = searchParams.get('post');
    if (sharedPostId && sharedPostId.trim()) {
      navigate(`${baseCommonsPath}/post/${encodeURIComponent(sharedPostId.trim())}`, { replace: true });
    }
  }, [searchParams, baseCommonsPath, navigate]);

  const normalizedRouteSubj = (routeSubject || '').toLowerCase();
  const subjectFilter =
    normalizedRouteSubj === 'computer-science'
      ? 'computer'
      : normalizedRouteSubj || searchParams.get('subject') || 'all';
  const classFilter = searchParams.get('class') || 'all';

  const setFeedTab = useCallback(
    (nextTab: FeedTabKey) => {
      // Switch to the new tab's own list in the same render before router navigation completes
      setFeedTabState(nextTab);
      const nextParams = new URLSearchParams(searchParams);
      if (nextTab === 'all') {
        nextParams.delete('tab');
      } else {
        nextParams.set('tab', nextTab);
      }
      const qs = nextParams.toString();
      const targetPath =
        subjectFilter !== 'all'
          ? `/commons/subject/${subjectFilter}`
          : baseCommonsPath;
      navigate(`${targetPath}${qs ? `?${qs}` : ''}`);
    },
    [searchParams, subjectFilter, baseCommonsPath, navigate]
  );

  const setSubjectFilter = useCallback(
    (nextSubj: string) => {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('subject');
      const qs = nextParams.toString();
      if (nextSubj === 'all') {
        navigate(`${baseCommonsPath}${qs ? `?${qs}` : ''}`);
      } else {
        navigate(`/commons/subject/${nextSubj}${qs ? `?${qs}` : ''}`);
      }
    },
    [searchParams, baseCommonsPath, navigate]
  );

  const setClassFilter = useCallback(
    (nextClass: string) => {
      const nextParams = new URLSearchParams(searchParams);
      if (nextClass === 'all') {
        nextParams.delete('class');
      } else {
        nextParams.set('class', nextClass);
      }
      setSearchParams(nextParams, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  // Segmented control liquid stretch state
  const [segStretching, setSegStretching] = useState(false);
  const triggerSegStretch = useCallback(() => {
    setSegStretching(false);
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        setSegStretching(true);
        window.setTimeout(() => setSegStretching(false), 475);
      });
    }
  }, []);
  const feedTabIndex =
    feedTab === 'all' ? 0 : feedTab === 'trending' ? 1 : feedTab === 'following' ? 2 : 3;
  const [aiMentorRowDismissed, setAiMentorRowDismissed] = useState<boolean>(() =>
    isAiMentorRowDismissedForSession()
  );

  // Synchronous cache for user's following list so Following tab can decide immediately before any query
  const [followingIds, setFollowingIds] = useState<string[] | null>(() => {
    if (isGuestOrAnon || !user?.uid) return [];
    return getCachedFollowingIds(user.uid);
  });

  useEffect(() => {
    if (isGuestOrAnon || !user?.uid) {
      setFollowingIds([]);
      return;
    }
    const cached = getCachedFollowingIds(user.uid);
    if (cached !== null) {
      setFollowingIds(cached);
    } else {
      setFollowingIds(null);
    }
    let cancelled = false;
    void getFollowingIds(user.uid)
      .then((ids) => {
        if (!cancelled) {
          setFollowingIds(ids);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFollowingIds((prev) => prev ?? []);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isGuestOrAnon, user?.uid]);

  // Separate posts state, loading flag, loaded flag, pagination, and error per tab: all, trending, following
  const initialAllCached = useMemo(
    () => getInitialCachedCommonsFeed('all', user?.uid),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [postsByTab, setPostsByTab] = useState<Record<FeedTabKey, CommonsPost[]>>(() => {
    const allSeed = initialAllCached?.posts ? sortCommonsPosts(initialAllCached.posts) : [];
    const trendingSeed = allSeed.length > 0 ? rankTrendingPosts(allSeed) : [];
    return {
      all: allSeed,
      trending: trendingSeed,
      following: [],
      saved: [],
    };
  });

  const [loadingByTab, setLoadingByTab] = useState<Record<FeedTabKey, boolean>>(() => ({
    all: !initialAllCached || initialAllCached.posts.length === 0,
    trending: !initialAllCached || initialAllCached.posts.length === 0,
    following: !isGuestOrAnon && followingIds === null,
    saved: false,
  }));

  const [loadedByTab, setLoadedByTab] = useState<Record<FeedTabKey, boolean>>(() => ({
    all: Boolean(initialAllCached && initialAllCached.posts.length > 0),
    trending: Boolean(initialAllCached && initialAllCached.posts.length > 0),
    following: isGuestOrAnon || (followingIds !== null && followingIds.length === 0),
    saved: isGuestOrAnon,
  }));

  const [loadErrorByTab, setLoadErrorByTab] = useState<Record<FeedTabKey, string | null>>({
    all: null,
    trending: null,
    following: null,
    saved: null,
  });

  const [hasMoreByTab, setHasMoreByTab] = useState<Record<FeedTabKey, boolean>>(() => ({
    all: Boolean(initialAllCached?.hasMore),
    trending: Boolean(initialAllCached?.hasMore),
    following: false,
    saved: false,
  }));

  const [lastDocByTab, setLastDocByTab] = useState<Record<FeedTabKey, any>>(() => ({
    all: initialAllCached?.lastDoc ?? null,
    trending: initialAllCached?.lastDoc ?? null,
    following: null,
    saved: null,
  }));

  const [loadingMoreByTab, setLoadingMoreByTab] = useState<Record<FeedTabKey, boolean>>({
    all: false,
    trending: false,
    following: false,
    saved: false,
  });

  const [backendMode, setBackendMode] = useState<'cloudflare-d1-r2' | 'preview-demo' | null>(
    () => initialAllCached?.backendMode || null
  );
  const unreadNotifCount = useUnreadNotificationsCount();
  const recentCreatedPostRef = useRef<CommonsPost | null>(null);

  // Per-tab request IDs to prevent race conditions when switching tabs rapidly
  const requestIdByTabRef = useRef<Record<FeedTabKey, number>>({
    all: 0,
    trending: 0,
    following: 0,
    saved: 0,
  });

  // Modals & Composer Config
  const [wizardConfig, setWizardConfig] = useState<{
    isOpen: boolean;
    initialType?: CommonsPostType;
    initialAnonymous?: boolean;
    initialStep?: 1 | 2;
    triggerUploadOnMount?: 'photo' | 'file' | null;
  }>({ isOpen: Boolean(initialCompose && user) });

  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [commentsPost, setCommentsPost] = useState<CommonsPost | null>(null);
  const [reportPost, setReportPost] = useState<CommonsPost | null>(null);

  // Back to top indicator
  const [showBackToTop, setShowBackToTop] = useState(false);

  // Measure sticky header height dynamically so tabs bar always stacks directly below it with zero overlap or gap
  const stickyHeaderWrapRef = useRef<HTMLDivElement | null>(null);
  const [stickyHeaderHeight, setStickyHeaderHeight] = useState<number>(76);

  useEffect(() => {
    const el = stickyHeaderWrapRef.current;
    if (!el) return;
    const measure = () => {
      const next = Math.floor(el.getBoundingClientRect().height);
      if (next > 0) {
        setStickyHeaderHeight((prev) => (prev === next ? prev : next));
      }
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure, { passive: true });
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Pull-to-refresh state
  const [isPulling, setIsPulling] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const touchStartY = useRef(0);

  useEffect(() => {
    let rafId = 0;
    const handleScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const over = getPageScrollY() > 380;
        setShowBackToTop((prev) => (prev === over ? prev : over));
      });
    };
    const unsubscribe = subscribePageScroll(handleScroll);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      unsubscribe();
    };
  }, []);

  const scrollToTop = () => {
    scrollPageToTop('smooth');
  };

  const targetPostId = searchParams.get('post') || searchParams.get('id');

  const loadPosts = useCallback(
    async (forceLoadingState = false, tabToLoad: FeedTabKey = feedTab) => {
      const reqId = ++requestIdByTabRef.current[tabToLoad];

      // 0. SAVED TAB: Load bookmarked posts from D1 post_saves
      if (tabToLoad === 'saved') {
        if (isGuestOrAnon || !user?.uid) {
          setPostsByTab((prev) => ({ ...prev, saved: [] }));
          setLoadingByTab((prev) => ({ ...prev, saved: false }));
          setLoadedByTab((prev) => ({ ...prev, saved: true }));
          setHasMoreByTab((prev) => ({ ...prev, saved: false }));
          setLastDocByTab((prev) => ({ ...prev, saved: null }));
          setLoadErrorByTab((prev) => ({ ...prev, saved: null }));
          return;
        }
        setLoadingByTab((prev) => ({ ...prev, saved: true }));
        setLoadErrorByTab((prev) => ({ ...prev, saved: null }));
        try {
          const savedList = await fetchUserSavedPosts(user.uid);
          if (requestIdByTabRef.current.saved !== reqId) return;
          const hydratedSaved = savedList.map((p) => ({
            ...p,
            savedByMe: true,
          }));
          setPostsByTab((prev) => ({ ...prev, saved: hydratedSaved }));
          setHasMoreByTab((prev) => ({ ...prev, saved: false }));
          setLastDocByTab((prev) => ({ ...prev, saved: null }));
          setLoadedByTab((prev) => ({ ...prev, saved: true }));
        } catch (err: unknown) {
          if (requestIdByTabRef.current.saved !== reqId) return;
          const msg = err instanceof Error ? err.message : 'Could not load saved posts';
          setLoadErrorByTab((prev) => ({ ...prev, saved: msg }));
        } finally {
          if (requestIdByTabRef.current.saved === reqId) {
            setLoadingByTab((prev) => ({ ...prev, saved: false }));
            setLoadedByTab((prev) => ({ ...prev, saved: true }));
          }
        }
        return;
      }

      // 1. FOLLOWING TAB: Decide from the user's following list BEFORE running any feed query
      if (tabToLoad === 'following') {
        if (isGuestOrAnon || !user?.uid) {
          setPostsByTab((prev) => ({ ...prev, following: [] }));
          setLoadingByTab((prev) => ({ ...prev, following: false }));
          setLoadedByTab((prev) => ({ ...prev, following: true }));
          setHasMoreByTab((prev) => ({ ...prev, following: false }));
          setLastDocByTab((prev) => ({ ...prev, following: null }));
          setLoadErrorByTab((prev) => ({ ...prev, following: null }));
          return;
        }

        const syncFollowing = getCachedFollowingIds(user.uid);
        if (syncFollowing !== null && syncFollowing.length === 0 && !forceLoadingState) {
          setFollowingIds([]);
          setPostsByTab((prev) => ({ ...prev, following: [] }));
          setLoadingByTab((prev) => ({ ...prev, following: false }));
          setLoadedByTab((prev) => ({ ...prev, following: true }));
          setHasMoreByTab((prev) => ({ ...prev, following: false }));
          setLastDocByTab((prev) => ({ ...prev, following: null }));
          setLoadErrorByTab((prev) => ({ ...prev, following: null }));
          // Refresh following list in background in case user recently followed someone
          void getFollowingIds(user.uid, 200, { forceRefresh: true }).then((freshIds) => {
            if (requestIdByTabRef.current.following !== reqId) return;
            if (freshIds.length > 0) {
              setFollowingIds(freshIds);
            }
          });
          return;
        }

        if (syncFollowing === null || forceLoadingState) {
          setLoadingByTab((prev) => ({ ...prev, following: true }));
        }
        setLoadErrorByTab((prev) => ({ ...prev, following: null }));

        try {
          const resolvedFollowingIds =
            syncFollowing !== null && !forceLoadingState
              ? syncFollowing
              : await getFollowingIds(user.uid, 200, { forceRefresh: forceLoadingState });

          if (requestIdByTabRef.current.following !== reqId) return;
          setFollowingIds(resolvedFollowingIds);

          if (resolvedFollowingIds.length === 0) {
            setPostsByTab((prev) => ({ ...prev, following: [] }));
            setLoadingByTab((prev) => ({ ...prev, following: false }));
            setLoadedByTab((prev) => ({ ...prev, following: true }));
            setHasMoreByTab((prev) => ({ ...prev, following: false }));
            setLastDocByTab((prev) => ({ ...prev, following: null }));
            return;
          }

          const followingSet = new Set(resolvedFollowingIds.map((id) => String(id).trim()));
          const res = await fetchCommonsPosts({
            feedTab: 'following',
            followingUids: resolvedFollowingIds,
            subject: subjectFilter !== 'all' ? subjectFilter : undefined,
            pageSize: 20,
            currentUid: user.uid,
          });

          if (requestIdByTabRef.current.following !== reqId) return;

          // Client-side filter again: Following shows ONLY posts whose authorUid is in followingSet
          const strictlyFiltered = res.posts.filter(
            (p) => !p.isAnonymous && Boolean(p.authorUid) && followingSet.has(String(p.authorUid))
          );

          setPostsByTab((prev) => ({
            ...prev,
            following: sortCommonsPosts(strictlyFiltered),
          }));
          setLastDocByTab((prev) => ({ ...prev, following: res.lastDoc }));
          setHasMoreByTab((prev) => ({ ...prev, following: res.hasMore }));
          setLoadedByTab((prev) => ({ ...prev, following: true }));
          setBackendMode(res.backendMode || 'cloudflare-d1-r2');
        } catch (err: unknown) {
          if (requestIdByTabRef.current.following !== reqId) return;
          console.warn('[CommonsFeedPage] following fetch error:', err);
          const msg = err instanceof Error ? err.message : 'Could not load posts';
          setPostsByTab((prev) => {
            if (prev.following.length === 0) {
              setLoadErrorByTab((ePrev) => ({ ...ePrev, following: msg }));
              setLastDocByTab((dPrev) => ({ ...dPrev, following: null }));
              setHasMoreByTab((hPrev) => ({ ...hPrev, following: false }));
            }
            return prev;
          });
        } finally {
          if (requestIdByTabRef.current.following === reqId) {
            setLoadingByTab((prev) => ({ ...prev, following: false }));
            setLoadedByTab((prev) => ({ ...prev, following: true }));
          }
        }
        return;
      }

      // 2. ALL or TRENDING TAB
      const cachedNow = getInitialCachedCommonsFeed('all', user?.uid);
      if (cachedNow && cachedNow.posts.length > 0 && !forceLoadingState) {
        setPostsByTab((prev) => {
          if (prev[tabToLoad].length > 0) return prev;
          const nextList =
            tabToLoad === 'trending'
              ? rankTrendingPosts(cachedNow.posts)
              : sortCommonsPosts(cachedNow.posts);
          return { ...prev, [tabToLoad]: nextList };
        });
        setLastDocByTab((prev) => ({
          ...prev,
          [tabToLoad]: prev[tabToLoad] !== null ? prev[tabToLoad] : cachedNow.lastDoc,
        }));
        setHasMoreByTab((prev) => ({
          ...prev,
          [tabToLoad]: prev[tabToLoad] ? prev[tabToLoad] : cachedNow.hasMore,
        }));
        setLoadingByTab((prev) => ({ ...prev, [tabToLoad]: false }));
        setLoadedByTab((prev) => ({ ...prev, [tabToLoad]: true }));
      } else {
        setLoadingByTab((prev) => ({ ...prev, [tabToLoad]: true }));
      }
      setLoadErrorByTab((prev) => ({ ...prev, [tabToLoad]: null }));

      try {
        const [targetPost, res] = await Promise.all([
          targetPostId && tabToLoad === 'all'
            ? fetchCommonsPostById(targetPostId)
            : Promise.resolve(null),
          fetchCommonsPosts({
            feedTab: tabToLoad,
            sortBy: tabToLoad === 'trending' ? 'trending' : 'newest',
            subject: subjectFilter !== 'all' ? subjectFilter : undefined,
            pageSize: 20,
            currentUid: user?.uid,
          }),
        ]);

        if (requestIdByTabRef.current[tabToLoad] !== reqId) return;

        let combined = res.posts;
        if (
          tabToLoad === 'all' &&
          targetPost &&
          !combined.some((p) => p.id === targetPost.id)
        ) {
          combined = [targetPost, ...combined];
        }
        if (
          recentCreatedPostRef.current &&
          !combined.some((p) => p.id === recentCreatedPostRef.current!.id)
        ) {
          combined = [recentCreatedPostRef.current, ...combined];
        }

        const ordered =
          tabToLoad === 'trending' ? rankTrendingPosts(combined) : sortCommonsPosts(combined);

        setPostsByTab((prev) => ({
          ...prev,
          [tabToLoad]: ordered,
        }));
        setLastDocByTab((prev) => ({ ...prev, [tabToLoad]: res.lastDoc }));
        setHasMoreByTab((prev) => ({ ...prev, [tabToLoad]: res.hasMore }));
        setLoadedByTab((prev) => ({ ...prev, [tabToLoad]: true }));
        setBackendMode(res.backendMode || 'cloudflare-d1-r2');
      } catch (err: unknown) {
        if (requestIdByTabRef.current[tabToLoad] !== reqId) return;
        console.warn('[CommonsFeedPage] fetch error:', err);
        const msg = err instanceof Error ? err.message : 'Could not load community posts';
        setPostsByTab((prev) => {
          if (prev[tabToLoad].length === 0) {
            setLoadErrorByTab((ePrev) => ({ ...ePrev, [tabToLoad]: msg }));
            setLastDocByTab((dPrev) => ({ ...dPrev, [tabToLoad]: null }));
            setHasMoreByTab((hPrev) => ({ ...hPrev, [tabToLoad]: false }));
          }
          return prev;
        });
      } finally {
        if (requestIdByTabRef.current[tabToLoad] === reqId) {
          setLoadingByTab((prev) => ({ ...prev, [tabToLoad]: false }));
          setLoadedByTab((prev) => ({ ...prev, [tabToLoad]: true }));
        }
      }
    },
    [feedTab, isGuestOrAnon, user?.uid, targetPostId, subjectFilter]
  );

  useEffect(() => {
    void loadPosts(false, feedTab);
  }, [loadPosts, feedTab, followingIds?.length]);

  const activePosts = postsByTab[feedTab];
  const loading = loadingByTab[feedTab] || !loadedByTab[feedTab];
  const loadError = loadErrorByTab[feedTab];
  const hasMore = hasMoreByTab[feedTab];
  const lastDoc = lastDocByTab[feedTab];
  const loadingMore = loadingMoreByTab[feedTab];

  const handleLoadMore = useCallback(async () => {
    const activeTab = feedTab;
    const currentLastDoc = lastDocByTab[activeTab];
    if (currentLastDoc === null || currentLastDoc === undefined || loadingMoreByTab[activeTab]) {
      return;
    }
    if (activeTab === 'following' && (!followingIds || followingIds.length === 0)) {
      return;
    }
    if (activeTab === 'saved') {
      return;
    }
    const reqId = requestIdByTabRef.current[activeTab];
    setLoadingMoreByTab((prev) => ({ ...prev, [activeTab]: true }));
    try {
      const res = await fetchCommonsPosts({
        feedTab: activeTab,
        sortBy: activeTab === 'trending' ? 'trending' : 'newest',
        followingUids: activeTab === 'following' ? followingIds || [] : undefined,
        subject: subjectFilter !== 'all' ? subjectFilter : undefined,
        lastDoc: currentLastDoc,
        pageSize: 20,
        currentUid: user?.uid,
      });
      if (requestIdByTabRef.current[activeTab] !== reqId) return;

      const followingSet =
        activeTab === 'following' ? new Set((followingIds || []).map((id) => String(id).trim())) : null;

      setPostsByTab((prev) => {
        const currentList = prev[activeTab];
        const existingIds = new Set(currentList.map((p) => p.id));
        let newPosts = res.posts.filter((p) => !existingIds.has(p.id));
        if (followingSet) {
          newPosts = newPosts.filter(
            (p) => !p.isAnonymous && Boolean(p.authorUid) && followingSet.has(String(p.authorUid))
          );
        }
        const merged = [...currentList, ...newPosts];
        return {
          ...prev,
          [activeTab]:
            activeTab === 'trending' ? rankTrendingPosts(merged) : sortCommonsPosts(merged),
        };
      });
      setLastDocByTab((prev) => ({ ...prev, [activeTab]: res.lastDoc }));
      setHasMoreByTab((prev) => ({ ...prev, [activeTab]: res.hasMore }));
    } catch (err: unknown) {
      console.warn('[CommonsFeedPage] load more notice:', err);
    } finally {
      setLoadingMoreByTab((prev) => ({ ...prev, [activeTab]: false }));
    }
  }, [feedTab, lastDocByTab, loadingMoreByTab, followingIds, user?.uid, subjectFilter]);

  const { config: adsConfig } = useAdsConfig();
  const commonsFeedEveryN = Math.max(2, adsConfig.slots.commons_feed?.everyN || 5);
  const displayedPosts = useMemo(() => {
    // Strictly read only the active tab's own list; never show another tab's posts
    if (feedTab === 'following') {
      if (isGuestOrAnon || !followingIds || followingIds.length === 0) {
        return [];
      }
    }
    let list = [...activePosts];
    if (feedTab === 'following') {
      const followingSet = new Set((followingIds || []).map((id) => String(id).trim()));
      list = list.filter(
        (p) => !p.isAnonymous && Boolean(p.authorUid) && followingSet.has(String(p.authorUid))
      );
    }
    if (subjectFilter !== 'all') {
      const sf = subjectFilter.toLowerCase();
      list = list.filter((p) => {
        const sub = (p.subject || '').toLowerCase();
        return (
          sub.includes(sf) ||
          (sf === 'computer' && sub.includes('computer')) ||
          (p.tags || []).some((t) => t.toLowerCase().includes(sf))
        );
      });
    }
    if (classFilter !== 'all') {
      const cf = classFilter.toLowerCase();
      list = list.filter((p) => {
        const rawClass = String(p.classLevel || '').replace(/^Class\s+/i, '').trim().toLowerCase();
        const hay = `${p.target || ''} ${p.classLevel || ''} ${p.board || ''} ${p.chapter || ''} ${p.title || ''} ${(p.tags || []).join(' ')}`.toLowerCase();
        if (cf === 'fbise') {
          return hay.includes('fbise') || hay.includes('federal');
        }
        if (cf === 'ecat') {
          return hay.includes('ecat') || hay.includes('net') || hay.includes('nust') || hay.includes('fast') || hay.includes('engineering') || String(p.subject || '').toLowerCase() === 'mathematics';
        }
        if (cf === 'punjab') {
          return hay.includes('punjab') || hay.includes('lahore') || hay.includes('bise') || hay.includes('general');
        }
        if (cf === 'class 9' || cf === '9') {
          return rawClass === '9' || hay.includes('class 9') || hay.includes('ssc-i');
        }
        if (cf === 'class 10' || cf === '10') {
          return rawClass === '10' || hay.includes('class 10') || hay.includes('ssc-ii');
        }
        if (cf === '11' || cf === 'class 11') {
          return rawClass === '11' || hay.includes('class 11') || hay.includes('hssc-i');
        }
        if (cf === '12' || cf === 'class 12') {
          return rawClass === '12' || hay.includes('class 12') || hay.includes('hssc-ii') || hay.includes('mdcat');
        }
        return hay.includes(cf);
      });
    }
    if (feedTab === 'trending') {
      list = rankTrendingPosts(list);
    }
    return list;
  }, [activePosts, feedTab, isGuestOrAnon, followingIds, subjectFilter, classFilter]);

  // Chunk rendered cards 20 at a time so large cached/trending/filtered lists never mount all DOM nodes at once
  const COMMONS_RENDER_CHUNK = 20;
  const [visiblePostCount, setVisiblePostCount] = useState<number>(COMMONS_RENDER_CHUNK);

  useEffect(() => {
    setVisiblePostCount(COMMONS_RENDER_CHUNK);
  }, [feedTab, subjectFilter, classFilter]);

  const visibleDisplayedPosts = useMemo(
    () => displayedPosts.slice(0, visiblePostCount),
    [displayedPosts, visiblePostCount]
  );

  const hasLocalMore = visiblePostCount < displayedPosts.length;
  const hasAnyMore = hasLocalMore || hasMore;

  // Infinite scroll trigger via IntersectionObserver sentinel
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!hasAnyMore || loadingMore || loading) return;
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0].isIntersecting) return;
        if (hasLocalMore) {
          setVisiblePostCount((prev) => prev + COMMONS_RENDER_CHUNK);
        } else if (hasMore) {
          setVisiblePostCount((prev) => prev + COMMONS_RENDER_CHUNK);
          void handleLoadMore();
        }
      },
      { rootMargin: '800px 0px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [hasAnyMore, hasLocalMore, hasMore, loadingMore, loading, handleLoadMore]);

  // Mobile pull-to-refresh touch handlers (never interfere with normal downward scrolling)
  const handleTouchStart = (e: React.TouchEvent) => {
    if (getPageScrollY() <= 0) {
      touchStartY.current = e.touches[0].clientY;
      setIsPulling(true);
    } else {
      setIsPulling(false);
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!isPulling) return;
    if (getPageScrollY() > 0) {
      setIsPulling(false);
      setPullDistance(0);
      return;
    }
    const currentY = e.touches[0].clientY;
    const diff = currentY - touchStartY.current;
    if (diff <= 0) {
      setIsPulling(false);
      setPullDistance(0);
      return;
    }
    setPullDistance(Math.min(diff * 0.4, 75));
  };

  const handleTouchEnd = () => {
    if (isPulling) {
      if (pullDistance > 55) {
        void loadPosts(true, feedTab);
      }
      setIsPulling(false);
      setPullDistance(0);
    }
  };

  const handlePostCreated = useCallback(
    (_postId: string, optimisticPost?: CommonsPost) => {
      setFeedTab('all');
      setSubjectFilter('all');
      setClassFilter('all');
      if (optimisticPost) {
        recentCreatedPostRef.current = optimisticPost;
        setPostsByTab((prev) => ({
          ...prev,
          all: sortCommonsPosts([
            optimisticPost,
            ...prev.all.filter((p) => p.id !== optimisticPost.id),
          ]),
          trending: rankTrendingPosts([
            optimisticPost,
            ...prev.trending.filter((p) => p.id !== optimisticPost.id),
          ]),
        }));
      }
      scrollPageToTop('smooth');
      void loadPosts(false, 'all');
    },
    [loadPosts, setClassFilter, setFeedTab, setSubjectFilter]
  );

  const handleDeletePost = useCallback(
    async (postId: string) => {
      if (!user) return;
      try {
        await deleteCommonsPost(postId, user.uid, isAdmin);
        setPostsByTab((prev) => ({
          all: prev.all.filter((p) => p.id !== postId),
          trending: prev.trending.filter((p) => p.id !== postId),
          following: prev.following.filter((p) => p.id !== postId),
          saved: prev.saved.filter((p) => p.id !== postId),
        }));
      } catch (err: unknown) {
        const msg =
          err instanceof Error ? err.message : 'Could not delete post.';
        console.warn('[CommonsFeedPage] Delete failed:', msg);
      }
    },
    [user, isAdmin]
  );

  const handleOpenComments = useCallback(
    (p: CommonsPost) => {
      navigate(`/commons/post/${buildEntitySlug(p.id, p.title)}#comments`);
    },
    [navigate]
  );
  const handleOpenReport = useCallback((p: CommonsPost) => setReportPost(p), []);
  const handleAuthorClick = useCallback(
    (authorUid: string) => openProfile(authorUid),
    [openProfile]
  );

  const openComposerWithGate = (config: {
    initialType?: CommonsPostType;
    initialAnonymous?: boolean;
    initialStep?: 1 | 2;
    triggerUploadOnMount?: 'photo' | 'file' | null;
  }) => {
    requireAuth('create a post or share study material in Boardly Commons', () => {
      setWizardConfig({ isOpen: true, ...config });
    });
  };

  return (
    <div
      data-student-page="commons"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      style={{ '--commons-header-h': `${stickyHeaderHeight}px` } as React.CSSProperties}
      className="boardly-feed-container w-full max-w-2xl min-w-0 box-border overflow-x-clip mx-auto space-y-3 pb-12"
    >
      {isPublicRoute && (
        <PageMeta
          title="Boardly Commons — Free Student Notes, Solved Past Papers & Doubts"
          description="Browse free peer-shared study notes, solved board past papers, formula sheets, and entrance test Q&A across Mathematics, Physics, Chemistry, Biology, and Computer Science."
          canonicalPath="/commons"
        />
      )}

      {/* ── Floating Glass Top Bar: "Commons", Search, Material Library, Guidelines, Refresh ── */}
      <div
        ref={stickyHeaderWrapRef}
        data-scroll-hide-top="true"
        className="commons-sticky-header-wrap sticky top-0 z-40 w-full max-w-full pt-2 pb-1.5 pointer-events-none bg-transparent border-0 shadow-none backdrop-blur-none"
      >
        <header className="commons-top-header glass glass-card allow-backdrop-blur rounded-[30px] px-4 sm:px-5 py-3 flex items-center justify-between gap-2.5 w-full max-w-full min-w-0 box-border overflow-x-clip transition-colors pointer-events-auto">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span
              className="w-2 h-2 rounded-full bg-[#D71921] shadow-[0_0_10px_#D71921] shrink-0"
              aria-hidden="true"
            />
            <h1
              className="text-lg sm:text-xl tracking-tight text-primary truncate"
              style={{ fontFamily: "'Doto', var(--font-dot), monospace", fontWeight: 800 }}
            >
              Boardly Commons
            </h1>
          </div>
          <p className="text-xs text-muted truncate mt-0.5">
            {t('commons.subtitle')}
          </p>
        </div>

        {/* Right Action Icons: Material Library, Search, Guidelines, Notifications, Refresh (all >= 44px circular glass buttons) */}
        <div className="flex items-center gap-1.5 shrink-0">
          <Link
            to="/material"
            className="ios-circle-btn text-secondary hover:text-primary"
            title={t('commons.materialLibrary')}
            aria-label={t('commons.materialLibrary')}
          >
            <FolderOpen size={18} />
          </Link>

          <button
            type="button"
            onClick={() => setSearchModalOpen(true)}
            className="ios-circle-btn text-secondary hover:text-primary cursor-pointer"
            title={t('commons.searchTitle')}
            aria-label={t('common.search')}
          >
            <Search size={18} />
          </button>

          <Link
            to="/guidelines"
            className="ios-circle-btn text-secondary hover:text-primary"
            title={t('commons.guidelines')}
            aria-label={t('commons.guidelines')}
          >
            <Shield size={18} />
          </Link>

          <Link
            to="/dashboard/notifications"
            className="relative ios-circle-btn text-secondary hover:text-primary"
            title={t('nav.notifications')}
            aria-label={t('nav.notifications')}
          >
            <Bell size={18} />
            {unreadNotifCount > 0 && (
              <span className="ltr-nums absolute top-1.5 end-1.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#D71921] text-white text-[10px] font-bold flex items-center justify-center leading-none">
                {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
              </span>
            )}
          </Link>

          <button
            type="button"
            onClick={() => loadPosts()}
            disabled={loading}
            className="ios-circle-btn text-secondary hover:text-primary cursor-pointer"
            title={t('common.refresh')}
            aria-label={t('common.refresh')}
          >
            <RefreshCw size={18} />
          </button>
        </div>
      </header>
      </div>

      {/* Pull-to-refresh mobile visual indicator */}
      {pullDistance > 0 && (
        <div
          className="flex justify-center items-center overflow-hidden transition-all text-xs text-muted px-4"
          style={{ height: `${pullDistance}px` }}
        >
          <RefreshCw
            size={18}
            className={`text-accent transition-transform ${pullDistance > 55 ? 'rotate-180 scale-110' : ''}`}
          />
        </div>
      )}

      {/* ── Post Composer Card (Facebook style: "What's on your mind?") ── */}
      <div className="glass-card rounded-[28px] p-4 sm:p-5 space-y-3 w-full max-w-full min-w-0 box-border overflow-x-hidden">
        <div className="flex items-center gap-3 min-w-0">
          <div
            onClick={() => (user ? openProfile(user.uid) : openComposerWithGate({ initialStep: 1 }))}
            className="shrink-0 cursor-pointer transition-transform hover:scale-105"
            title={user ? t('nav.viewProfile') : t('nav.signIn')}
          >
            <BoardlyAvatar
              uid={user?.uid}
              equippedAvatar={
                profile?.equipped?.avatar ||
                (profile as any)?.equippedAvatar ||
                (profile as any)?.avatar
              }
              frame={profile?.equipped?.frame || (profile as any)?.frame}
              name={getDisplayName(
                {
                  display_name: profile?.display_name ?? profile?.displayName,
                  realName: profile?.realName ?? profile?.name ?? user?.displayName,
                  username: profile?.username,
                },
                ''
              )}
              loading={(authStatus === 'loading' || profileLoading) && !user?.uid && !profile?.uid}
              isSuperAdmin={
                isAdmin ||
                user?.uid === 'A5YMRimdHRcmeDWutxtUGt2e4hf2'
              }
              size={38}
            />
          </div>

          <button
            type="button"
            onClick={() => openComposerWithGate({ initialStep: 1 })}
            className="flex-1 min-w-0 text-start px-4 py-2.5 rounded-full bg-surface-muted hover:bg-surface-raised border border-border text-muted text-xs sm:text-sm transition-colors cursor-pointer truncate"
          >
            {t('commons.writeSomething')}
          </button>
        </div>

        <div className="dotted-divider my-1" aria-hidden="true" />

        {/* Quick action buttons row: Photo, File, Doubt, Anonymous */}
        <div className="flex flex-wrap items-center justify-between gap-1 pt-1 w-full max-w-full min-w-0">
          <button
            type="button"
            onClick={() =>
              openComposerWithGate({
                initialStep: 2,
                triggerUploadOnMount: 'photo',
              })
            }
            className="flex-1 min-w-0 flex items-center justify-center gap-1.5 py-2 px-1 rounded-full text-[11px] sm:text-xs font-semibold text-secondary hover:text-primary hover:bg-surface-muted transition-colors cursor-pointer min-h-[44px] whitespace-nowrap"
          >
            <ImageIcon size={15} className="text-emerald-500 shrink-0" />
            <span className="truncate">{t('commons.photo')}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              openComposerWithGate({
                initialStep: 2,
                triggerUploadOnMount: 'file',
              })
            }
            className="flex-1 min-w-0 flex items-center justify-center gap-1.5 py-2 px-1 rounded-full text-[11px] sm:text-xs font-semibold text-secondary hover:text-primary hover:bg-surface-muted transition-colors cursor-pointer min-h-[44px] whitespace-nowrap"
          >
            <Paperclip size={15} className="text-blue-500 shrink-0" />
            <span className="truncate">{t('commons.file')}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              openComposerWithGate({
                initialStep: 2,
                initialType: 'doubt',
              })
            }
            className="flex-1 min-w-0 flex items-center justify-center gap-1.5 py-2 px-1 rounded-full text-[11px] sm:text-xs font-semibold text-secondary hover:text-primary hover:bg-surface-muted transition-colors cursor-pointer min-h-[44px] whitespace-nowrap"
          >
            <HelpCircle size={15} className="text-amber-500 shrink-0" />
            <span className="truncate">{t('commons.doubt')}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              openComposerWithGate({
                initialStep: 2,
                initialAnonymous: true,
              })
            }
            className="flex-1 min-w-0 flex items-center justify-center gap-1.5 py-2 px-1 rounded-full text-[11px] sm:text-xs font-semibold text-secondary hover:text-primary hover:bg-surface-muted transition-colors cursor-pointer min-h-[44px] whitespace-nowrap"
          >
            <EyeOff size={15} className="text-purple-500 shrink-0" />
            <span className="truncate">{t('commons.anonymous')}</span>
          </button>
        </div>
      </div>

      {backendMode === 'preview-demo' && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200 flex items-center justify-between gap-2 w-full max-w-full min-w-0 box-border">
          <span className="font-semibold min-w-0 [overflow-wrap:anywhere] [word-break:break-word]">
            Preview Mode — Showing sample community posts while live cloud storage is offline.
          </span>
          <a
            href="/api/health"
            target="_blank"
            rel="noopener noreferrer"
            className="underline font-bold shrink-0 hover:text-white"
          >
            Check /api/health
          </a>
        </div>
      )}

      {/* ── Subject & Class Filters ── */}
      <div className="flex flex-wrap items-center gap-1.5 pt-1 w-full max-w-full min-w-0">
        {SUBJECT_FILTERS.map((s) => (
          <button
            key={s.slug}
            type="button"
            onClick={() => setSubjectFilter(s.slug)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
              subjectFilter === s.slug
                ? 'bg-accent text-white border-accent'
                : 'bg-surface border-border text-secondary hover:text-primary'
            }`}
          >
            {s.slug === 'all' ? t('dashboard.allSubjects') : s.label}
          </button>
        ))}
        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          aria-label={t('commons.allClassesBoards')}
          className="ms-auto max-w-full px-3 py-1.5 rounded-full text-xs font-medium bg-surface border border-border text-secondary focus:outline-none"
        >
          <option value="all">{t('commons.allClassesBoards')}</option>
          <option value="class 9">Class 9 (SSC-I)</option>
          <option value="class 10">Class 10 (SSC-II)</option>
          <option value="11">Class 11 (HSSC-I)</option>
          <option value="12">Class 12 (HSSC-II)</option>
          <option value="mdcat">MDCAT</option>
          <option value="ecat">ECAT / NET</option>
          <option value="fbise">FBISE / Federal Board</option>
          <option value="sindh">Sindh Board</option>
          <option value="punjab">Punjab Board</option>
        </select>
      </div>

      {/* ── Segmented Control in a Floating Glass Track: "All", "Trending", "Following", "Saved" ── */}
      <div
        data-commons-tabs-bar="true"
        data-scroll-hide-top="true"
        style={{ top: 'var(--commons-header-h, 76px)' }}
        className="commons-sticky-tabs-bar sticky z-30 w-full max-w-full py-1.5 flex items-center justify-between gap-2 min-w-0 box-border bg-transparent border-0 shadow-none backdrop-blur-none pointer-events-none"
      >
        <div
          role="tablist"
          aria-label={t('commons.title')}
          className="ios-seg-track pointer-events-auto flex-1 grid grid-cols-4 items-center"
        >
          <div
            aria-hidden="true"
            className="ios-seg-thumb"
            style={{
              width: 'calc((100% - 8px) / 4)',
              left: isRtl ? 'auto' : '4px',
              right: isRtl ? '4px' : 'auto',
              transform: `translate3d(${isRtl ? -feedTabIndex * 100 : feedTabIndex * 100}%, 0, 0)`,
            }}
          >
            <div className={`ios-seg-thumb-inner ${segStretching ? 'is-stretching' : ''}`} />
          </div>

          <button
            type="button"
            role="tab"
            aria-selected={feedTab === 'all'}
            onClick={() => {
              if (feedTab !== 'all') triggerSegStretch();
              setFeedTab('all');
            }}
            className={`ios-seg-btn ${feedTab === 'all' ? 'is-active' : ''}`}
          >
            {t('common.all')}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={feedTab === 'trending'}
            onClick={() => {
              if (feedTab !== 'trending') triggerSegStretch();
              setFeedTab('trending');
            }}
            className={`ios-seg-btn ${feedTab === 'trending' ? 'is-active' : ''}`}
          >
            {t('commons.sortTrending')}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={feedTab === 'following'}
            onClick={() => {
              if (feedTab !== 'following') triggerSegStretch();
              setFeedTab('following');
            }}
            className={`ios-seg-btn ${feedTab === 'following' ? 'is-active' : ''}`}
          >
            {t('common.following')}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={feedTab === 'saved'}
            onClick={() => {
              if (feedTab !== 'saved') triggerSegStretch();
              setFeedTab('saved');
            }}
            className={`ios-seg-btn ${feedTab === 'saved' ? 'is-active' : ''}`}
          >
            {t('commons.bookmarked') || 'Saved'}
          </button>
        </div>

        <Link
          to="/search"
          className="commons-tabs-search-pill pointer-events-auto px-3.5 min-h-[44px] rounded-full glass-pill inline-flex items-center justify-center text-xs text-muted hover:text-primary font-semibold transition-colors shrink-0"
        >
          {t('common.search')} {isRtl ? '←' : '→'}
        </Link>
      </div>

      {/* ── Posts Stream (15 at a time, staggered entry, Facebook-style post skeletons) ── */}
      <div className="boardly-feed-container commons-feed-stream relative z-[1] stagger-list w-full max-w-full min-w-0 box-border overflow-x-clip space-y-3 pt-1 pb-6">
        {loading && displayedPosts.length === 0 ? (
          <FeedPostSkeletonList count={3} />
        ) : loadError ? (
          /* Error state with retry */
          <div className="p-8 text-center rounded-2xl border border-tag-danger-text/30 bg-tag-danger-bg space-y-3 shadow-xs">
            <AlertTriangle size={28} className="mx-auto text-accent" />
            <h3 className="text-sm font-semibold text-primary">
              {t('commons.loadErrorTitle')}
            </h3>
            <p className="text-xs text-muted max-w-sm mx-auto leading-relaxed">
              {t('commons.loadErrorDesc')}
            </p>
            <button
              onClick={() => void loadPosts(true, feedTab)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-xl bg-surface border border-border text-primary hover:bg-surface-muted transition-colors cursor-pointer shadow-xs"
            >
              <RefreshCw size={14} />
              <span>{t('common.retry')}</span>
            </button>
          </div>
        ) : displayedPosts.length === 0 ? (
          /* Empty state */
          <div className="p-10 text-center rounded-2xl border border-border bg-surface space-y-3 shadow-xs">
            <BookOpen size={32} className="mx-auto text-muted" />
            <h3 className="text-sm font-bold text-primary">
              {feedTab === 'saved'
                ? isGuestOrAnon
                  ? 'Sign in to view your saved posts'
                  : 'No saved posts yet'
                : feedTab === 'following'
                ? isGuestOrAnon
                  ? t('commons.signInToFollowTitle')
                  : !followingIds || followingIds.length === 0
                  ? t('commons.notFollowingTitle')
                  : t('commons.noFollowingPostsTitle')
                : subjectFilter !== 'all' || classFilter !== 'all'
                ? t('commons.noFilterMatchTitle')
                : t('commons.emptyTitle')}
            </h3>
            <p className="text-xs text-muted max-w-sm mx-auto leading-relaxed">
              {feedTab === 'saved'
                ? isGuestOrAnon
                  ? 'Bookmark study notes, past papers, and explanations to revisit them anytime.'
                  : 'Tap the bookmark icon on any post in Commons to save it here.'
                : feedTab === 'following'
                ? isGuestOrAnon
                  ? t('commons.signInToFollowDesc')
                  : !followingIds || followingIds.length === 0
                  ? t('commons.notFollowingDesc')
                  : subjectFilter !== 'all' || classFilter !== 'all'
                  ? t('commons.noFilterMatchDesc')
                  : t('commons.noFollowingPostsDesc')
                : t('commons.emptyDesc')}
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              {feedTab === 'saved' ? (
                isGuestOrAnon ? (
                  <button
                    type="button"
                    onClick={() => requireAuth('view your saved posts')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-accent text-on-accent hover:opacity-90 transition-colors cursor-pointer shadow-xs"
                  >
                    <span>{t('nav.signIn')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setFeedTab('all')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-accent text-on-accent hover:opacity-90 transition-colors cursor-pointer shadow-xs"
                  >
                    <Compass size={14} />
                    <span>{t('commons.exploreAllPosts')}</span>
                  </button>
                )
              ) : feedTab === 'following' ? (
                isGuestOrAnon ? (
                  <button
                    type="button"
                    onClick={() => requireAuth('view posts from students you follow')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-accent text-on-accent hover:opacity-90 transition-colors cursor-pointer shadow-xs"
                  >
                    <span>{t('nav.signIn')}</span>
                  </button>
                ) : !followingIds || followingIds.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => setFeedTab('all')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-accent text-on-accent hover:opacity-90 transition-colors cursor-pointer shadow-xs"
                  >
                    <Compass size={14} />
                    <span>{t('commons.findPeople')}</span>
                  </button>
                ) : subjectFilter !== 'all' || classFilter !== 'all' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSubjectFilter('all');
                      setClassFilter('all');
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-accent text-on-accent hover:opacity-90 transition-colors cursor-pointer shadow-xs"
                  >
                    <Compass size={14} />
                    <span>{t('commons.resetFilters')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setFeedTab('all')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-accent text-on-accent hover:opacity-90 transition-colors cursor-pointer shadow-xs"
                  >
                    <Compass size={14} />
                    <span>{t('commons.exploreAllPosts')}</span>
                  </button>
                )
              ) : subjectFilter !== 'all' || classFilter !== 'all' ? (
                <button
                  type="button"
                  onClick={() => {
                    setSubjectFilter('all');
                    setClassFilter('all');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-accent text-on-accent hover:opacity-90 transition-colors cursor-pointer shadow-xs"
                >
                  <Compass size={14} />
                  <span>{t('commons.resetFilters')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => openComposerWithGate({ initialStep: 1 })}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-accent text-on-accent hover:opacity-90 transition-colors cursor-pointer shadow-xs"
                >
                  <span>{t('commons.shareSomething')}</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          /* Real posts (paginated 20 at a time) + contextual AI Mentors row every 5 posts (starting after post 4) */
          visibleDisplayedPosts.map((post, postIdx) => {
            const showAiMentorRow =
              !aiMentorRowDismissed &&
              (postIdx === 3 || (postIdx > 3 && (postIdx - 3) % 5 === 0));
            const aiInsertionIndex = showAiMentorRow ? Math.floor((postIdx - 3) / 5) : 0;
            const feedSubjectForRow = showAiMentorRow
              ? inferDominantFeedSubject(
                  subjectFilter,
                  visibleDisplayedPosts.slice(Math.max(0, postIdx - 4), postIdx + 1)
                )
              : 'unknown';
            return (
              <Fragment key={post.id}>
                <CommonsPostCard
                  post={post}
                  currentUserId={user?.uid}
                  isAdmin={isAdmin}
                  onOpenComments={handleOpenComments}
                  onOpenReport={handleOpenReport}
                  onDeletePost={handleDeletePost}
                  onAuthorClick={handleAuthorClick}
                />
                {showAiMentorRow && (
                  <AiMentorFeedRow
                    insertionIndex={aiInsertionIndex}
                    feedSubject={feedSubjectForRow}
                    onDismiss={() => setAiMentorRowDismissed(true)}
                  />
                )}
                {(postIdx + 1) % commonsFeedEveryN === 0 && (
                  <AdSlot
                    slotId="commons_feed"
                    instanceKey={`commons-${postIdx}`}
                    wrapperClassName="my-5 sm:my-6"
                  />
                )}
              </Fragment>
            );
          })
        )}

        {/* Infinite Scroll Sentinel */}
        {hasAnyMore && <div ref={sentinelRef} className="h-6 w-full" />}

        {loadingMore && (
          <div className="py-2">
            <FeedPostSkeletonCard withAttachment={false} />
          </div>
        )}
      </div>

      {/* ── Floating "Back to top" Chip (Positioned above mobile bottom nav so they never overlap) ── */}
      {showBackToTop && (
        <button
          onClick={scrollToTop}
          className="commons-back-to-top fixed bottom-[calc(var(--sdn-dock-safe-area)+12px)] end-4 sm:end-8 z-50 px-3.5 py-2 rounded-full border border-border text-primary shadow-lg text-xs font-semibold flex items-center gap-1.5 hover:scale-105 active:scale-95 transition-all cursor-pointer"
          title={t('commons.backToTop')}
        >
          <ArrowUp size={14} />
          <span>{t('commons.backToTop')}</span>
        </button>
      )}

      {/* ── Modals & Drawers ── */}
      {user && (
        <PostingWizardModal
          isOpen={wizardConfig.isOpen}
          onClose={() => setWizardConfig({ isOpen: false })}
          onPostCreated={handlePostCreated}
          currentUser={{
            uid: user.uid,
            email: user.email,
            displayName: profile?.displayName || user.displayName,
            photoURL: null,
            equippedAvatar:
              profile?.equipped?.avatar ||
              (profile as any)?.avatar ||
              (profile as any)?.equippedAvatar ||
              null,
            frame: profile?.equipped?.frame || (profile as any)?.frame || null,
            avatarUrl: null,
            role: profile?.role || undefined,
            customRole: (profile as any)?.customRole || null,
          }}
          initialType={wizardConfig.initialType}
          initialAnonymous={wizardConfig.initialAnonymous}
          initialStep={wizardConfig.initialStep}
          triggerUploadOnMount={wizardConfig.triggerUploadOnMount}
        />
      )}

      <CommonsCommentsDrawer
        post={commentsPost}
        isOpen={Boolean(commentsPost)}
        onClose={() => setCommentsPost(null)}
        currentUser={
          user
            ? {
                uid: user.uid,
                displayName: profile?.displayName || user.displayName,
                photoURL: null,
                equippedAvatar:
                  profile?.equipped?.avatar ||
                  (profile as any)?.avatar ||
                  (profile as any)?.equippedAvatar,
                frame: profile?.equipped?.frame || (profile as any)?.frame,
                avatarUrl: null,
              }
            : null
        }
      />

      <CommonsReportModal
        post={reportPost}
        isOpen={Boolean(reportPost)}
        onClose={() => setReportPost(null)}
        reporterUid={user?.uid || null}
      />

      <CommonsSearchModal
        isOpen={searchModalOpen}
        onClose={() => setSearchModalOpen(false)}
        posts={postsByTab.all}
        currentUserId={user?.uid}
        onSelectPost={(post: CommonsPost) => {
          setSearchModalOpen(false);
          navigate(`/commons/post/${buildEntitySlug(post.id, post.title)}`);
        }}
        onOpenComments={(p: CommonsPost) => {
          setSearchModalOpen(false);
          setCommentsPost(p);
        }}
        onOpenReport={(p: CommonsPost) => {
          setSearchModalOpen(false);
          setReportPost(p);
        }}
        onOpenUserProfile={(uid: string) => {
          setSearchModalOpen(false);
          openProfile(uid);
        }}
      />
    </div>
  );
}
