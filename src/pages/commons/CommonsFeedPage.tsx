import { useCommonsStories } from '@/hooks/useCommonsStories';
import { isStoryPost, storyExpiresAt } from '@/lib/storyLifetime';
import React, {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useUserProfile } from '@/hooks/useUserProfile';
import { useWallet } from '@/hooks/useWallet';
import { useAuth } from '@/contexts/AuthContext';
import { useAuthGate } from '@/contexts/AuthGateContext';
import { useProfileModal } from '@/contexts/ProfileModalContext';
import { CommonsReportModal } from '@/components/commons/CommonsReportModal';
import { PageMeta } from '@/components/ui/PageMeta';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { getEquippedLoadout } from '@/utils/userStateSource';
import {
  getCachedPublicProfile,
  subscribePublicProfile,
  type PublicUserProfile,
} from '@/services/publicProfileService';
import { AdSlot } from '@/components/AdSlot';
import { useAdsConfig } from '@/services/adsConfigService';
import {
  deleteCommonsPost,
  fetchCommonsPostById,
  fetchCommonsPosts,
  fetchUserSavedPosts,
  getInitialCachedCommonsFeed,
  sortCommonsPosts,
} from '@/services/commonsService';
import { getCachedFollowingIds, getFollowingIds } from '@/services/followService';
import type { CommonsPost } from '@/types/commons';
import { getDisplayName } from '@/utils/displayName';
import { getPageScrollY, scrollPageToTop, subscribePageScroll } from '@/utils/scrollContainer';
import {
  FILTER_SUBJECT_NAMES,
  prefersReducedMotion,
  resolveSubjectTheme,
  shortUniversityLabel,
  subjectNameToSlug,
  subjectSlugToName,
} from '@/components/commons/v2/commonsTheme';
import { CommonsIcon } from '@/components/commons/v2/CommonsIcons';
import {
  CommonsStoriesRow,
  CommonsStoryViewer,
  deriveStoriesFromPosts,
  useSeenStories,
} from '@/components/commons/v2/CommonsStoriesRow';
import { CommonsPostCardV2 } from '@/components/commons/v2/CommonsPostCardV2';
import { CommonsSuggestionCard } from '@/components/commons/v2/CommonsSuggestionCard';
import type { MentorSuggestionIdea } from '@/components/commons/v2/commonsDailyMentorIdeas';
import { useCommonsMentorIdeas } from '@/components/commons/v2/useCommonsMentorIdeas';
import { CommonsPostViewModal } from '@/components/commons/v2/CommonsPostViewModal';
import { CommonsSearchSheet } from '@/components/commons/v2/CommonsSearchSheet';
import { menuItemIndex } from '@/components/commons/v2/commonsKeyboard';
import {
  CommonsComposerSheet,
  type ComposerInitialState,
} from '@/components/commons/v2/CommonsComposerSheet';
import {
  CommonsPickerSheet,
  type CommonsPickerConfig,
} from '@/components/commons/v2/CommonsPickerSheet';

type FeedTabKey = 'all' | 'trending' | 'following' | 'saved';

const TAB_ITEMS: Array<{ key: FeedTabKey; label: string }> = [
  { key: 'all', label: 'Latest' },
  { key: 'trending', label: 'Trending' },
  { key: 'following', label: 'Following' },
  { key: 'saved', label: 'Saved' },
];

const COMPOSER_PROMPTS = [
  'Share a note, doubt or paper…',
  'Ask a doubt from your past paper…',
  'Post your solved notes…',
];

function extractCreatedMs(post: CommonsPost): number {
  const raw = (post as { createdAt?: unknown }).createdAt;
  if (typeof raw === 'number') return raw;
  if (raw && typeof (raw as { toMillis?: () => number }).toMillis === 'function') {
    return (raw as { toMillis: () => number }).toMillis();
  }
  if (typeof raw === 'string') return Date.parse(raw) || 0;
  return 0;
}

function rankTrendingPosts(list: CommonsPost[]): CommonsPost[] {
  if (list.length <= 1) return [...list];
  const now = Date.now();
  return [...list].sort((a, b) => {
    if (a.isPinned && !b.isPinned) return -1;
    if (!a.isPinned && b.isPinned) return 1;
    const aCreated = extractCreatedMs(a);
    const bCreated = extractCreatedMs(b);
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

function matchesClassOrUniversity(post: CommonsPost, filterValue: string): boolean {
  const cf = filterValue.trim().toLowerCase();
  if (!cf || cf === 'all') return true;
  const rawClass = String(post.classLevel || '')
    .replace(/^Class\s+/i, '')
    .trim()
    .toLowerCase();
  const hay = `${post.target || ''} ${post.classLevel || ''} ${post.board || ''} ${post.chapter || ''} ${post.title || ''} ${(post.tags || []).join(' ')}`.toLowerCase();

  if (cf === 'fbise' || cf.includes('federal')) {
    return hay.includes('fbise') || hay.includes('federal');
  }
  if (cf === 'ecat') {
    return (
      hay.includes('ecat') ||
      hay.includes('net') ||
      hay.includes('nust') ||
      hay.includes('fast') ||
      hay.includes('engineering')
    );
  }
  if (cf.includes('punjab')) {
    return hay.includes('punjab') || hay.includes('lahore') || hay.includes('bise');
  }
  if (cf.includes('sindh')) {
    return hay.includes('sindh') || hay.includes('karachi');
  }
  if (cf.includes('kpk')) {
    return hay.includes('kpk') || hay.includes('peshawar');
  }
  if (cf === 'class 9' || cf === '9' || cf.includes('class 9')) {
    return rawClass === '9' || hay.includes('class 9') || hay.includes('ssc-i');
  }
  if (cf === 'class 10' || cf === '10' || cf.includes('class 10')) {
    return rawClass === '10' || hay.includes('class 10') || hay.includes('ssc-ii');
  }
  if (cf === '11' || cf === 'class 11' || cf.includes('class 11')) {
    return rawClass === '11' || hay.includes('class 11') || hay.includes('hssc-i');
  }
  if (cf === '12' || cf === 'class 12' || cf.includes('class 12')) {
    return (
      rawClass === '12' ||
      hay.includes('class 12') ||
      hay.includes('hssc-ii') ||
      hay.includes('mdcat')
    );
  }
  // Match acronym inside parentheses or first significant token (e.g. "NUST — ..." -> "nust")
  const primaryToken = cf.split(/[—–(-]/)[0].trim();
  if (primaryToken.length >= 2 && hay.includes(primaryToken)) return true;
  return hay.includes(cf);
}

export function CommonsFeedPage({ initialCompose = false }: { initialCompose?: boolean }) {
  const mentorIdeas = useCommonsMentorIdeas();
  const { user, profile } = useUserProfile();
  const { equipped: walletEquipped } = useWallet();
  const { isAdmin, isGuest } = useAuth();
  const { requireAuth } = useAuthGate();
  const { openProfile } = useProfileModal();
  const location = useLocation();
  const navigate = useNavigate();
  const { subject: routeSubject } = useParams<{ subject?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { config: adsConfig } = useAdsConfig();

  const isPublicRoute = location.pathname.startsWith('/commons');
  const baseCommonsPath = location.pathname.startsWith('/dashboard/commons')
    ? '/dashboard/commons'
    : '/commons';
  const isGuestOrAnon = Boolean(!user || isGuest || user.uid.startsWith('guest_'));

  const [liveOwnPublicProfile, setLiveOwnPublicProfile] = useState<PublicUserProfile | null>(() =>
    user?.uid && !isGuestOrAnon ? getCachedPublicProfile(user.uid) : null
  );

  useEffect(() => {
    if (!user?.uid || isGuestOrAnon) {
      setLiveOwnPublicProfile(null);
      return;
    }
    const cached = getCachedPublicProfile(user.uid);
    if (cached) setLiveOwnPublicProfile(cached);
    return subscribePublicProfile(user.uid, (updated) => {
      setLiveOwnPublicProfile(updated);
    });
  }, [user?.uid, isGuestOrAnon]);

  // Resolve current display name & initial for composer + post views
  const currentUserDisplayName = useMemo(
    () =>
      getDisplayName(
        {
          display_name: profile?.display_name ?? profile?.displayName,
          realName: profile?.realName ?? profile?.name ?? user?.displayName,
          username: profile?.username,
        },
        'Student'
      ),
    [profile, user]
  );

  const currentUserPayload = useMemo(() => {
    if (!user || isGuestOrAnon) return null;
    const p = profile as Record<string, unknown> | null | undefined;
    const loadout = getEquippedLoadout({
      uid: user.uid,
      equipped: walletEquipped,
      avatar: (p?.avatar as string | undefined) || liveOwnPublicProfile?.avatar || undefined,
      equippedAvatar:
        (p?.equippedAvatar as string | undefined) ||
        liveOwnPublicProfile?.equippedAvatar ||
        undefined,
      equippedFrame:
        (p?.equippedFrame as string | undefined) ||
        (p?.frame as string | undefined) ||
        liveOwnPublicProfile?.equippedFrame ||
        undefined,
      photoURL:
        (p?.avatarUrl as string | undefined) ||
        (p?.photoURL as string | undefined) ||
        liveOwnPublicProfile?.avatarUrl ||
        liveOwnPublicProfile?.photoURL ||
        undefined,
    });
    return {
      uid: user.uid,
      email: user.email ?? null,
      displayName: currentUserDisplayName,
      equippedAvatar:
        liveOwnPublicProfile?.equipped?.avatar ??
        liveOwnPublicProfile?.equippedAvatar ??
        loadout.avatar ??
        null,
      avatarUrl:
        liveOwnPublicProfile?.photoURL ??
        liveOwnPublicProfile?.avatarUrl ??
        loadout.photoURL ??
        null,
      frame:
        liveOwnPublicProfile?.equipped?.frame ??
        liveOwnPublicProfile?.equippedFrame ??
        loadout.frame ??
        null,
      role: (p?.role as string | undefined) || null,
      customRole: (p?.customRole as string | undefined) || null,
    };
  }, [user, isGuestOrAnon, profile, walletEquipped, liveOwnPublicProfile, currentUserDisplayName]);

  // URL feed tab sync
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

  // Support legacy shared links (/commons?post=<id>)
  useEffect(() => {
    const sharedPostId = searchParams.get('post');
    if (sharedPostId && sharedPostId.trim()) {
      const remaining = new URLSearchParams(searchParams);
      remaining.delete('post');
      navigate({
        pathname: `/commons/post/${encodeURIComponent(sharedPostId.trim())}`,
        search: remaining.toString(),
        hash: location.hash,
      }, { replace: true });
    }
  }, [searchParams, location.hash, navigate]);

  // Subject & Class/University filters (kept in URL search params so user stays in redesigned Commons)
  const normalizedRouteSubj = (routeSubject || '').toLowerCase();
  const subjectFilter =
    normalizedRouteSubj === 'computer-science'
      ? 'computer'
      : normalizedRouteSubj || searchParams.get('subject') || 'all';
  const classFilter = searchParams.get('class') || 'all';

  const activeSubjectName = useMemo(
    () => (subjectFilter === 'all' ? 'All' : subjectSlugToName(subjectFilter)),
    [subjectFilter]
  );

  const stickyAccentColor = useMemo(() => {
    if (subjectFilter === 'all') return 'var(--bodi-accent)';
    return resolveSubjectTheme(activeSubjectName).color;
  }, [subjectFilter, activeSubjectName]);

  const setFeedTab = useCallback(
    (nextTab: FeedTabKey) => {
      setFeedTabState(nextTab);
      const nextParams = new URLSearchParams(searchParams);
      if (nextTab === 'all') {
        nextParams.delete('tab');
      } else {
        nextParams.set('tab', nextTab);
      }
      const qs = nextParams.toString();
      navigate(`${baseCommonsPath}${qs ? `?${qs}` : ''}`, { replace: true });
    },
    [searchParams, baseCommonsPath, navigate]
  );

  const setSubjectFilter = useCallback(
    (nextSubjSlug: string) => {
      const nextParams = new URLSearchParams(searchParams);
      if (nextSubjSlug === 'all') {
        nextParams.delete('subject');
      } else {
        nextParams.set('subject', nextSubjSlug);
      }
      setSearchParams(nextParams, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  const setClassFilter = useCallback(
    (nextClass: string) => {
      const nextParams = new URLSearchParams(searchParams);
      if (!nextClass || nextClass === 'all' || nextClass === 'All') {
        nextParams.delete('class');
      } else {
        nextParams.set('class', nextClass);
      }
      setSearchParams(nextParams, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  // Toast feedback
  const [toastMsg, setToastMsg] = useState('');
  const [toastVisible, setToastVisible] = useState(false);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setToastVisible(true);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastVisible(false);
    }, 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // More menu dropdown
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  const moreMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const moreMenuId = useId();
  const menuOpenEdgeRef = useRef<'first' | 'last'>('first');

  function moreMenuItems() {
    return Array.from(moreMenuRef.current?.querySelectorAll<HTMLAnchorElement>('[role="menuitem"]') ?? []);
  }

  useLayoutEffect(() => {
    if (!moreMenuOpen) return;
    const items = moreMenuItems();
    items[menuOpenEdgeRef.current === 'last' ? items.length - 1 : 0]?.focus();
  }, [moreMenuOpen]);

  function onMoreMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && moreMenuOpen) {
      event.preventDefault();
      event.stopPropagation();
      moreMenuButtonRef.current?.focus();
      setMoreMenuOpen(false);
      return;
    }
    if (!moreMenuOpen) {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      menuOpenEdgeRef.current = event.key === 'ArrowUp' ? 'last' : 'first';
      setMoreMenuOpen(true);
      return;
    }
    if (event.key === 'Tab') {
      // Start natural Tab order from the trigger, not the temporarily focused menu item.
      moreMenuButtonRef.current?.focus();
      setMoreMenuOpen(false);
      return;
    }
    const links = moreMenuItems();
    const next = menuItemIndex(event.key, links.findIndex((link) => link === document.activeElement), links.length);
    if (next !== null) {
      event.preventDefault();
      links[next]?.focus();
    }
  }

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [moreMenuOpen]);

  // Following IDs sync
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
        if (!cancelled) setFollowingIds(ids);
      })
      .catch(() => {
        if (!cancelled) setFollowingIds((prev) => prev ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [isGuestOrAnon, user?.uid]);

  // Per-tab feed states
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

  const [lastDocByTab, setLastDocByTab] = useState<Record<FeedTabKey, unknown>>(() => ({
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

  const recentCreatedPostRef = useRef<CommonsPost | null>(null);
  const [newPostIds, setNewPostIds] = useState<Set<string>>(() => new Set());
  const requestIdByTabRef = useRef<Record<FeedTabKey, number>>({
    all: 0,
    trending: 0,
    following: 0,
    saved: 0,
  });

  // Overlays state
  const [composerOpen, setComposerOpen] = useState(Boolean(initialCompose && user && !isGuestOrAnon));
  const [composerInitial, setComposerInitial] = useState<ComposerInitialState | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInitialQuery, setSearchInitialQuery] = useState('');
  const searchBarRef = useRef<HTMLButtonElement | null>(null);
  const [activePostView, setActivePostView] = useState<{
    post: CommonsPost;
    jumpToComments?: boolean;
  } | null>(null);
  const [postViewStack, setPostViewStack] = useState<CommonsPost[]>([]);
  const [pickerConfig, setPickerConfig] = useState<CommonsPickerConfig | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; alt?: string } | null>(null);
  const [storyId, setStoryId] = useState<string | null>(null);
  const [reportPost, setReportPost] = useState<CommonsPost | null>(null);

  // Rotating composer prompt (stops when composer is open or reduced-motion)
  const [promptIndex, setPromptIndex] = useState(0);
  useEffect(() => {
    if (composerOpen || prefersReducedMotion()) return;
    const timer = window.setInterval(() => {
      setPromptIndex((prev) => (prev + 1) % COMPOSER_PROMPTS.length);
    }, 3200);
    return () => window.clearInterval(timer);
  }, [composerOpen]);

  // Sliding tab indicator measurement
  const tabsRowRef = useRef<HTMLDivElement | null>(null);
  const tabButtonRefs = useRef<Record<FeedTabKey, HTMLButtonElement | null>>({
    all: null,
    trending: null,
    following: null,
    saved: null,
  });
  const [tabDotX, setTabDotX] = useState<number>(16);

  const measureTabIndicator = useCallback(() => {
    const row = tabsRowRef.current;
    const activeBtn = tabButtonRefs.current[feedTab];
    if (!row || !activeBtn) return;
    const rowRect = row.getBoundingClientRect();
    const btnRect = activeBtn.getBoundingClientRect();
    const x = btnRect.left - rowRect.left + btnRect.width / 2 - 4;
    setTabDotX(Math.max(0, x));
  }, [feedTab]);

  useLayoutEffect(() => {
    measureTabIndicator();
  }, [measureTabIndicator]);

  useEffect(() => {
    window.addEventListener('resize', measureTabIndicator, { passive: true });
    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) measureTabIndicator();
      });
    }
    return () => {
      cancelled = true;
      window.removeEventListener('resize', measureTabIndicator);
    };
  }, [measureTabIndicator]);

  // Scroll tracking (uses shared scrollContainer helper)
  const [showBackToTop, setShowBackToTop] = useState(false);
  useEffect(() => {
    let rafId = 0;
    const handleScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const over = getPageScrollY() > 420;
        setShowBackToTop((prev) => (prev === over ? prev : over));
      });
    };
    const unsub = subscribePageScroll(handleScroll);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      unsub();
    };
  }, []);

  // Load posts per tab (exact existing data layer)
  const targetPostId = searchParams.get('post') || searchParams.get('id');

  const loadPosts = useCallback(
    async (forceLoadingState = false, tabToLoad: FeedTabKey = feedTab) => {
      const reqId = ++requestIdByTabRef.current[tabToLoad];

      // 0. SAVED TAB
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
          const hydratedSaved = savedList.map((p) => ({ ...p, savedByMe: true }));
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

      // 1. FOLLOWING TAB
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
          void getFollowingIds(user.uid, 200, { forceRefresh: true }).then((freshIds) => {
            if (requestIdByTabRef.current.following !== reqId) return;
            if (freshIds.length > 0) setFollowingIds(freshIds);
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
        } catch (err: unknown) {
          if (requestIdByTabRef.current.following !== reqId) return;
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

        setPostsByTab((prev) => ({ ...prev, [tabToLoad]: ordered }));
        setLastDocByTab((prev) => ({ ...prev, [tabToLoad]: res.lastDoc }));
        setHasMoreByTab((prev) => ({ ...prev, [tabToLoad]: res.hasMore }));
        setLoadedByTab((prev) => ({ ...prev, [tabToLoad]: true }));
      } catch (err: unknown) {
        if (requestIdByTabRef.current[tabToLoad] !== reqId) return;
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
  const loadingMore = loadingMoreByTab[feedTab];

  // Pagination load more
  const handleLoadMore = useCallback(async () => {
    const activeTab = feedTab;
    const currentLastDoc = lastDocByTab[activeTab];
    if (currentLastDoc === null || currentLastDoc === undefined || loadingMoreByTab[activeTab]) {
      return;
    }
    if (activeTab === 'following' && (!followingIds || followingIds.length === 0)) return;
    if (activeTab === 'saved') return;

    const reqId = requestIdByTabRef.current[activeTab];
    setLoadingMoreByTab((prev) => ({ ...prev, [activeTab]: true }));
    try {
      const res = await fetchCommonsPosts({
        feedTab: activeTab,
        sortBy: activeTab === 'trending' ? 'trending' : 'newest',
        followingUids: activeTab === 'following' ? followingIds || [] : undefined,
        subject: subjectFilter !== 'all' ? subjectFilter : undefined,
        lastDoc: currentLastDoc as never,
        pageSize: 20,
        currentUid: user?.uid,
      });
      if (requestIdByTabRef.current[activeTab] !== reqId) return;

      const followingSet =
        activeTab === 'following'
          ? new Set((followingIds || []).map((id) => String(id).trim()))
          : null;

      setPostsByTab((prev) => {
        const currentList = prev[activeTab];
        const existingIds = new Set(currentList.map((p) => p.id));
        let added = res.posts.filter((p) => !existingIds.has(p.id));
        if (followingSet) {
          added = added.filter(
            (p) => !p.isAnonymous && Boolean(p.authorUid) && followingSet.has(String(p.authorUid))
          );
        }
        const merged = [...currentList, ...added];
        return {
          ...prev,
          [activeTab]:
            activeTab === 'trending' ? rankTrendingPosts(merged) : sortCommonsPosts(merged),
        };
      });
      setLastDocByTab((prev) => ({ ...prev, [activeTab]: res.lastDoc }));
      setHasMoreByTab((prev) => ({ ...prev, [activeTab]: res.hasMore }));
    } catch {
      // Soft failure on infinite scroll
    } finally {
      setLoadingMoreByTab((prev) => ({ ...prev, [activeTab]: false }));
    }
  }, [feedTab, lastDocByTab, loadingMoreByTab, followingIds, user?.uid, subjectFilter]);

  // All unique posts across tabs for Stories, Search local index, and Relevant posts
  const allKnownPosts = useMemo(() => {
    const byId = new Map<string, CommonsPost>();
    for (const tab of ['all', 'trending', 'following', 'saved'] as FeedTabKey[]) {
      for (const p of postsByTab[tab]) {
        if (!byId.has(p.id)) byId.set(p.id, p);
      }
    }
    return Array.from(byId.values());
  }, [postsByTab]);

  const {posts: storyPosts, updateStory, now: storyNow, isPending: loadingStories, isError: storyError, refetch: retryStories} =
    useCommonsStories(allKnownPosts, activePostView?.post);
  const stories = useMemo(() => deriveStoriesFromPosts(storyPosts), [storyPosts]);
  const currentIndex = stories.findIndex(s => s.id === storyId);
  const activeStoryIndex = currentIndex < 0 ? null : currentIndex;
  const setActiveStoryIndex = useCallback((idx: number | null) => {
    setStoryId(idx === null ? null : stories[idx]?.id ?? null);
  }, [stories]);
  useEffect(() => {
    if (storyId && currentIndex < 0) setStoryId(null);
    const post = activePostView?.post;
    if (post && isStoryPost(post) && storyExpiresAt(post) <= storyNow) setActivePostView(null);
  }, [storyId, currentIndex, activePostView, storyNow]);
  const { seenIds, markSeen } = useSeenStories();

  // Filtered feed list
  const displayedPosts = useMemo(() => {
    if (feedTab === 'following' && (isGuestOrAnon || !followingIds || followingIds.length === 0)) {
      return [];
    }
    let list = activePosts.filter(p => !isStoryPost(p) || storyExpiresAt(p) > storyNow);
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
          (sf === 'computer' && (sub.includes('computer') || sub.includes('cs'))) ||
          (p.tags || []).some((tg) => tg.toLowerCase().includes(sf))
        );
      });
    }
    if (classFilter !== 'all') {
      list = list.filter((p) => matchesClassOrUniversity(p, classFilter));
    }
    if (feedTab === 'trending') {
      list = rankTrendingPosts(list);
    }
    return list;
  }, [activePosts, feedTab, isGuestOrAnon, followingIds, subjectFilter, classFilter, storyNow]);

  // Chunked rendering + IntersectionObserver infinite scroll
  const RENDER_CHUNK = 20;
  const [visiblePostCount, setVisiblePostCount] = useState(RENDER_CHUNK);
  useEffect(() => {
    setVisiblePostCount(RENDER_CHUNK);
  }, [feedTab, subjectFilter, classFilter]);

  const visibleDisplayedPosts = useMemo(
    () => displayedPosts.slice(0, visiblePostCount),
    [displayedPosts, visiblePostCount]
  );

  const hasLocalMore = visiblePostCount < displayedPosts.length;
  const hasAnyMore = hasLocalMore || hasMore;
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!hasAnyMore || loadingMore || loading) return;
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0].isIntersecting) return;
        if (hasLocalMore) {
          setVisiblePostCount((prev) => prev + RENDER_CHUNK);
        } else if (hasMore) {
          setVisiblePostCount((prev) => prev + RENDER_CHUNK);
          void handleLoadMore();
        }
      },
      { rootMargin: '700px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasAnyMore, hasLocalMore, hasMore, loadingMore, loading, handleLoadMore]);

  // Mobile pull-to-refresh
  // The indicator is outside layout. Dragging must not render the post list.
  const pullCue = useRef<HTMLDivElement>(null);
  const pull = useRef<{x:number; y:number; distance:number} | null>(null);
  const cancelPull = () => {
    if (!pull.current) return;
    pull.current = null;
    if (pullCue.current) pullCue.current.hidden = true;
  };
  const handleTouchStart = (e: React.TouchEvent) => {
    cancelPull();
    if (e.touches.length !== 1 || getPageScrollY() > 0) return;
    const touch = e.touches[0];
    pull.current = { x: touch.clientX, y: touch.clientY, distance: 0 };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const drag = pull.current;
    if (!drag) return;
    if (e.touches.length !== 1) return cancelPull();
    const dy = e.touches[0].clientY - drag.y;
    const dx = e.touches[0].clientX - drag.x;
    if (dy <= 0 || Math.abs(dx) > dy || getPageScrollY() > 0) return cancelPull();
    const cue = pullCue.current;
    if (!cue) return;
    const previous = drag.distance;
    drag.distance = Math.min(dy * 0.4, 72);
    cue.hidden = drag.distance <= 8;
    if (cue.hidden) return;
    if (previous <= 8 || (previous > 52) !== (drag.distance > 52)) {
      cue.textContent = drag.distance > 52 ? 'Release to refresh' : 'Pull to refresh';
    }
    cue.style.transform = 'translate3d(-50%,' + Math.round(drag.distance) + 'px,0)';
  };

  const handleTouchEnd = () => {
    const refresh = (pull.current?.distance ?? 0) > 52;
    cancelPull();
    if (refresh) {
      void loadPosts(true, feedTab);
      showToast('Refreshing feed…');
    }
  };

  // Composer trigger with auth gate
  const openComposer = useCallback(
    (initial?: ComposerInitialState) => {
      requireAuth('create a post or share study material in Boardly Commons', () => {
        setComposerInitial(initial ?? null);
        setComposerOpen(true);
      });
    },
    [requireAuth]
  );

  // Post created callback: drop new post into top of feed with .nw animation
  const handlePostCreated = useCallback(
    (createdPost: CommonsPost, isStory: boolean) => {
      if (isStory) updateStory(createdPost);
      recentCreatedPostRef.current = createdPost;
      setNewPostIds((prev) => {
        const next = new Set(prev);
        next.add(createdPost.id);
        return next;
      });
      setPostsByTab((prev) => ({
        ...prev,
        all: sortCommonsPosts([
          createdPost,
          ...prev.all.filter((p) => p.id !== createdPost.id),
        ]),
        trending: rankTrendingPosts([
          createdPost,
          ...prev.trending.filter((p) => p.id !== createdPost.id),
        ]),
      }));
      if (!isStory) {
        setFeedTab('all');
        setSubjectFilter('all');
        setClassFilter('all');
      }
      scrollPageToTop('smooth');
      window.setTimeout(() => {
        setNewPostIds((prev) => {
          if (!prev.has(createdPost.id)) return prev;
          const next = new Set(prev);
          next.delete(createdPost.id);
          return next;
        });
      }, 2400);
      void loadPosts(false, 'all');
    },
    [loadPosts, setClassFilter, setFeedTab, setSubjectFilter, updateStory]
  );

  // Delete post (confirmed via CommonsPickerSheet — never window.confirm)
  const requestDeletePost = useCallback(
    (post: CommonsPost) => {
      if (!user) return;
      setPickerConfig({
        mode: 'simple',
        title: 'Delete this post?',
        items: ['Delete post', 'Cancel'],
        dangerFirst: true,
        onSelect: (choice) => {
          if (choice !== 'Delete post') return;
          void deleteCommonsPost(post.id, user.uid, isAdmin)
            .then(() => {
              setPostsByTab((prev) => ({
                all: prev.all.filter((p) => p.id !== post.id),
                trending: prev.trending.filter((p) => p.id !== post.id),
                following: prev.following.filter((p) => p.id !== post.id),
                saved: prev.saved.filter((p) => p.id !== post.id),
              }));
              setActivePostView((cur) => (cur?.post.id === post.id ? null : cur));
              updateStory(post, true);
              showToast('Post deleted');
            })
            .catch(() => {
              showToast('Could not delete post');
            });
        },
      });
    },
    [user, isAdmin, showToast, updateStory]
  );

  // Open post in full-screen Post View
  const handleOpenPost = useCallback((post: CommonsPost, jumpToComments = false) => {
    setPostViewStack([]);
    setActivePostView({ post, jumpToComments });
  }, []);

  const handleSelectPostInsideView = useCallback(
    (nextPost: CommonsPost, pushToStack = true) => {
      setActivePostView((current) => {
        if (pushToStack && current?.post && current.post.id !== nextPost.id) {
          setPostViewStack((stk) => [...stk, current.post]);
        }
        return { post: nextPost, jumpToComments: false };
      });
    },
    []
  );

  const handlePopPostViewStack = useCallback(() => {
    if (postViewStack.length === 0) return false;
    const prevPost = postViewStack[postViewStack.length - 1];
    setPostViewStack((stk) => stk.slice(0, -1));
    setActivePostView({ post: prevPost, jumpToComments: false });
    return true;
  }, [postViewStack]);

  const handleCommentCountChange = useCallback((postId: string, newCount: number) => {
    setPostsByTab((prev) => {
      const update = (list: CommonsPost[]) =>
        list.map((p) => (p.id === postId ? { ...p, commentCount: newCount } : p));
      return {
        all: update(prev.all),
        trending: update(prev.trending),
        following: update(prev.following),
        saved: update(prev.saved),
      };
    });
    setActivePostView((cur) =>
      cur && cur.post.id === postId
        ? { ...cur, post: { ...cur.post, commentCount: newCount } }
        : cur
    );
  }, []);

  const handleUnsaveFromSavedTab = useCallback((postId: string) => {
    setPostsByTab((prev) => ({
      ...prev,
      saved: prev.saved.filter((p) => p.id !== postId),
    }));
  }, []);

  const handleOpenTag = useCallback((tag: string) => {
    const clean = tag.startsWith('#') ? tag : `#${tag}`;
    setActivePostView(null);
    setSearchInitialQuery(clean);
    setSearchOpen(true);
  }, []);

  const handleOpenImage = useCallback((url: string, alt?: string) => {
    setLightboxImage({ url, alt });
  }, []);

  const handleAuthorClick = useCallback(
    (uid: string) => {
      if (!uid) return;
      openProfile(uid);
    },
    [openProfile]
  );

  const handleTrySuggestion = useCallback(
    (idea: MentorSuggestionIdea) => {
      openComposer({
        isStory: idea.isStory,
        subject: idea.subject,
        text: idea.starterText,
      });
    },
    [openComposer]
  );

  const handlePostAsDoubtFromSearch = useCallback(
    (question: string, subject: string | null) => {
      setSearchOpen(false);
      openComposer({
        isDoubt: true,
        subject: subject || 'Physics',
        text: question,
      });
    },
    [openComposer]
  );

  const handleOpenStoryPost = useCallback(
    (postId: string) => {
      const found = storyPosts.find((p) => p.id === postId);
      setActiveStoryIndex(null);
      if (found) {
        handleOpenPost(found, false);
      }
    },
    [storyPosts, handleOpenPost, setActiveStoryIndex]
  );

  // Global Escape closes strictly the top-most open layer
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (pickerConfig) {
        e.preventDefault();
        setPickerConfig(null);
        return;
      }
      if (lightboxImage) {
        e.preventDefault();
        setLightboxImage(null);
        return;
      }
      if (activeStoryIndex !== null) {
        e.preventDefault();
        setActiveStoryIndex(null);
        return;
      }
      if (reportPost) {
        e.preventDefault();
        setReportPost(null);
        return;
      }
      if (composerOpen) {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('boardly:commons-composer-escape'));
        return;
      }
      if (activePostView) {
        e.preventDefault();
        if (!handlePopPostViewStack()) {
          setActivePostView(null);
        }
        return;
      }
      if (searchOpen) {
        e.preventDefault();
        setSearchOpen(false);
        searchBarRef.current?.focus({ preventScroll: true });
        return;
      }
      if (moreMenuOpen) {
        e.preventDefault();
        moreMenuButtonRef.current?.focus({ preventScroll: true });
        setMoreMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    pickerConfig,
    lightboxImage,
    activeStoryIndex,
    reportPost,
    composerOpen,
    activePostView,
    searchOpen,
    moreMenuOpen,
    handlePopPostViewStack,
  ]);

  const commonsFeedEveryN = Math.max(2, adsConfig.slots.commons_feed?.everyN || 5);
  const hasActiveFilters = subjectFilter !== 'all' || classFilter !== 'all';

  return (
    <div
      className="cm-root"
      data-student-page="commons"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={cancelPull}
    >
      {isPublicRoute && (
        <PageMeta
          title="Boardly Commons — Free Student Notes, Solved Past Papers & Doubts"
          description="Browse free peer-shared study notes, solved board past papers, formula sheets, and entrance test Q&A across Mathematics, Physics, Chemistry, Biology, and Computer Science."
          canonicalPath="/commons"
          noindex={
            location.pathname === '/commons/trending' ||
            location.pathname === '/commons/following'
          }
        />
      )}

      <div className="cm-wrap">
        {/* Pull-to-refresh subtle visual cue */}
        <div ref={pullCue} hidden
          className="pointer-events-none absolute left-1/2 top-0 z-40 whitespace-nowrap rounded-full bg-[var(--card)] px-4 py-2 text-xs font-semibold shadow-md"
        />

        {/* 1. HEADER */}
        <header className="cm-hd">
          <div className="cm-hd-title">
            <h1 className="cm-d">Commons</h1>
          </div>

          {/* More (…) dropdown */}
          <div
            ref={moreMenuRef}
            className="cm-more-wrap"
            onKeyDown={onMoreMenuKeyDown}
            onBlur={(event) => {
              if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) {
                setMoreMenuOpen(false);
              }
            }}
          >
            <button
              type="button"
              ref={moreMenuButtonRef}
              className="cm-rb cm-more-btn boardly-motion-control boardly-motion-press"
              aria-label="More options"
              aria-haspopup="menu"
              aria-controls={moreMenuId}
              aria-expanded={moreMenuOpen}
              onClick={() => {
                menuOpenEdgeRef.current = 'first';
                setMoreMenuOpen((v) => !v);
              }}
            >
              <CommonsIcon name="more" size={20} />
            </button>

            <div id={moreMenuId} className={`cm-mn ${moreMenuOpen ? 'on' : ''}`} role="menu" aria-label="More options" aria-hidden={!moreMenuOpen}>
              <Link
                to="/material"
                role="menuitem"
                tabIndex={-1}
                onClick={() => setMoreMenuOpen(false)}
              >
                <CommonsIcon name="book" size={20} />
                <span>Library</span>
              </Link>

              {isAdmin && (
                <Link
                  to="/admin/commons"
                  role="menuitem"
                  tabIndex={-1}
                  onClick={() => setMoreMenuOpen(false)}
                >
                  <CommonsIcon name="shield" size={20} />
                  <span>Moderation</span>
                </Link>
              )}

              <Link
                to="/guidelines"
                role="menuitem"
                tabIndex={-1}
                onClick={() => setMoreMenuOpen(false)}
              >
                <CommonsIcon name="guidelines" size={20} />
                <span>Guidelines</span>
              </Link>
            </div>
          </div>
        </header>

        {/* 2. SEARCH PILL */}
        <button
          ref={searchBarRef}
          type="button"
          className="cm-sp"
          aria-label="Search Boardly or ask AI Mentor"
          aria-expanded={searchOpen}
          onClick={() => {
            setSearchInitialQuery('');
            setSearchOpen(true);
          }}
        >
          <CommonsIcon name="search" size={19} />
          <span className="cm-sp-txt">Search Boardly or ask AI Mentor</span>
          <span className="cm-sp-ai" aria-hidden="true">
            <CommonsIcon name="ai" size={18} />
          </span>
        </button>

        {/* 3. CREATE-POST CARD */}
        <section className="cm-c cm-cp" aria-label="Create a post">
          <div className="cm-cr">
            <button
              type="button"
              className="cm-av cm-av-host"
              onClick={() =>
                user && !isGuestOrAnon
                  ? openProfile(user.uid)
                  : openComposer({})
              }
              aria-label={user && !isGuestOrAnon ? 'Open your profile' : 'Create a post'}
            >
              <UserAvatar
                user={
                  currentUserPayload || {
                    displayName: currentUserDisplayName,
                  }
                }
                size={42}
                preferExplicitProps={Boolean(
                  currentUserPayload?.equippedAvatar || currentUserPayload?.avatarUrl
                )}
              />
            </button>

            <button
              type="button"
              className="cm-pill"
              onClick={() => openComposer({})}
            >
              <span key={promptIndex} className="cm-pill-anim">
                {COMPOSER_PROMPTS[promptIndex]}
              </span>
            </button>

            <button
              type="button"
              className="cm-rb"
              aria-label="Add a photo"
              onClick={() => openComposer({ triggerPicker: 'photo' })}
            >
              <CommonsIcon name="photo" size={21} />
            </button>
          </div>

          <div className="cm-dv" aria-hidden="true" />

          <div className="cm-qs">
            <button
              type="button"
              className="cm-q"
              onClick={() => openComposer({ triggerPicker: 'photo' })}
            >
              <span className="cm-ib">
                <CommonsIcon name="photo" size={19} />
              </span>
              <span>Photo</span>
            </button>

            <button
              type="button"
              className="cm-q"
              onClick={() => openComposer({ triggerPicker: 'file' })}
            >
              <span className="cm-ib">
                <CommonsIcon name="file" size={19} />
              </span>
              <span>File</span>
            </button>

            <button
              type="button"
              className="cm-q"
              onClick={() => openComposer({ isDoubt: true })}
            >
              <span className="cm-ib">
                <CommonsIcon name="doubt" size={19} />
              </span>
              <span>Doubt</span>
            </button>

            <button
              type="button"
              className="cm-q"
              onClick={() => openComposer({ isAnonymous: true })}
            >
              <span className="cm-ib">
                <CommonsIcon name="anon" size={19} />
              </span>
              <span>Anonymous</span>
            </button>
          </div>
        </section>

        {/* 4. STORIES ROW */}
        <div className="cm-stories-slot">
          {stories.length === 0 && !loadingStories && !storyError ? (
            <button type="button" className="px-4 py-2 text-sm font-medium" onClick={() => openComposer({ isStory: true })}>+ Share a study tip</button>
          ) : <CommonsStoriesRow
            pending={loadingStories}
            retry={storyError ? () => void retryStories() : undefined}
            stories={stories}
            seenIds={seenIds}
            onCreateStory={() => openComposer({ isStory: true })}
            onOpenStoryIndex={(idx) => setActiveStoryIndex(idx)}
          />}
        </div>

        {/* 5. STICKY FILTER STRIP */}
        <div
          className="cm-stk cm-t"
          style={{ '--cm-ac': stickyAccentColor } as React.CSSProperties}
        >
          <div className="cm-chs" role="toolbar" aria-label="Filter posts">
            {/* Class / Board / University picker chip */}
            <button
              type="button"
              className={`cm-ch ${classFilter !== 'all' ? 'k' : ''}`}
              onClick={() =>
                setPickerConfig({
                  mode: 'university',
                  selected: classFilter === 'all' ? 'All' : classFilter,
                  includeAllOption: true,
                  onSelect: (value) => {
                    if (value === 'All') {
                      setClassFilter('all');
                    } else {
                      setClassFilter(value);
                    }
                  },
                })
              }
            >
              <span>
                {classFilter === 'all'
                  ? 'All classes'
                  : shortUniversityLabel(classFilter)}
              </span>
              <CommonsIcon name="chev" size={14} />
            </button>

            {/* All Subjects chip */}
            <button
              type="button"
              className={`cm-ch ${subjectFilter === 'all' ? 'on' : ''}`}
              style={{ '--cm-ac': 'var(--bodi-accent)' } as React.CSSProperties}
              onClick={() => setSubjectFilter('all')}
            >
              All
            </button>

            {/* Subject chips */}
            {FILTER_SUBJECT_NAMES.map((subjName) => {
              const theme = resolveSubjectTheme(subjName);
              const slug = subjectNameToSlug(subjName);
              const isSelected =
                subjectFilter.toLowerCase() === slug.toLowerCase() ||
                activeSubjectName.toLowerCase() === subjName.toLowerCase();
              return (
                <button
                  key={subjName}
                  type="button"
                  className={`cm-ch ${isSelected ? 'on' : ''}`}
                  style={{ '--cm-ac': theme.color } as React.CSSProperties}
                  onClick={() => setSubjectFilter(isSelected ? 'all' : slug)}
                >
                  <span aria-hidden="true">{theme.glyph}</span>
                  <span>{subjName}</span>
                </button>
              );
            })}
          </div>

          {/* Tabs: Latest / Trending / Following / Saved with sliding red/subject dot */}
          <div className="cm-tbs" ref={tabsRowRef} role="tablist" aria-label="Feed tabs">
            {TAB_ITEMS.map((tab) => {
              const isActive = feedTab === tab.key;
              return (
                <button
                  key={tab.key}
                  ref={(el) => {
                    tabButtonRefs.current[tab.key] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`cm-tb ${isActive ? 'on' : ''}`}
                  onClick={() => setFeedTab(tab.key)}
                >
                  <span>{tab.label}</span>
                  {tab.key === 'saved' && postsByTab.saved.length > 0 && (
                    <i>{postsByTab.saved.length}</i>
                  )}
                </button>
              );
            })}
            <span
              className="cm-ind"
              aria-hidden="true"
              style={{ transform: `translateX(${tabDotX}px)` }}
            />
          </div>
        </div>

        {/* 6. FEED */}
        <section className="cm-feed-sec" aria-label="Community posts">
          {loading && visibleDisplayedPosts.length === 0 ? (
            <div aria-busy="true" aria-label="Loading posts">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="cm-c cm-post st"
                  style={{
                    '--cm-ac': 'var(--cm-line)',
                    cursor: 'default',
                  } as React.CSSProperties}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div
                      style={{
                        width: 42,
                        height: 42,
                        borderRadius: '50%',
                        background: 'var(--cm-in)',
                      }}
                    />
                    <div style={{ flex: 1 }}>
                      <div
                        style={{
                          height: 14,
                          width: '42%',
                          borderRadius: 7,
                          background: 'var(--cm-in)',
                        }}
                      />
                      <div
                        style={{
                          height: 11,
                          width: '28%',
                          borderRadius: 6,
                          background: 'var(--cm-in)',
                          marginTop: 6,
                        }}
                      />
                    </div>
                  </div>
                  <div
                    style={{
                      height: 14,
                      width: '88%',
                      borderRadius: 7,
                      background: 'var(--cm-in)',
                      marginTop: 14,
                    }}
                  />
                  <div
                    style={{
                      height: 14,
                      width: '64%',
                      borderRadius: 7,
                      background: 'var(--cm-in)',
                      marginTop: 8,
                    }}
                  />
                </div>
              ))}
            </div>
          ) : loadError && visibleDisplayedPosts.length === 0 ? (
            <div className="cm-c cm-empty" style={{ marginTop: 14 }}>
              <b>Could not load posts</b>
              <p style={{ margin: '6px 0 14px' }}>{loadError}</p>
              <button
                type="button"
                className="cm-ch k"
                onClick={() => void loadPosts(true, feedTab)}
              >
                Try again
              </button>
            </div>
          ) : visibleDisplayedPosts.length === 0 ? (
            <div className="cm-c cm-empty" style={{ marginTop: 14 }}>
              {feedTab === 'saved' ? (
                <>
                  <b>No saved posts yet</b>
                  <p style={{ margin: '6px 0 14px' }}>
                    {isGuestOrAnon
                      ? 'Sign in to bookmark notes, solved papers, and doubts.'
                      : 'Tap the bookmark button on any post to keep it here for revision.'}
                  </p>
                  {isGuestOrAnon ? (
                    <button
                      type="button"
                      className="cm-ch k"
                      onClick={() => requireAuth('view your saved posts', undefined, '/saved')}
                    >
                      Sign in
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="cm-ch k"
                      onClick={() => setFeedTab('all')}
                    >
                      Browse latest posts
                    </button>
                  )}
                </>
              ) : feedTab === 'following' ? (
                <>
                  <b>
                    {isGuestOrAnon
                      ? 'Sign in to see posts from people you follow'
                      : 'Nothing in Following yet'}
                  </b>
                  <p style={{ margin: '6px 0 14px' }}>
                    {isGuestOrAnon
                      ? 'Follow classmates and teachers to build your study feed.'
                      : 'Open any post and tap Follow on the author to see their notes here.'}
                  </p>
                  {isGuestOrAnon ? (
                    <button
                      type="button"
                      className="cm-ch k"
                      onClick={() => requireAuth('view posts from people you follow', undefined, '/commons/following')}
                    >
                      Sign in
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="cm-ch k"
                      onClick={() => setFeedTab('all')}
                    >
                      Explore Latest
                    </button>
                  )}
                </>
              ) : hasActiveFilters ? (
                <>
                  <b>No posts match these filters</b>
                  <p style={{ margin: '6px 0 14px' }}>
                    Try switching subjects or clearing the class filter, or share the first note here.
                  </p>
                  <div style={{ display: 'flex', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="cm-ch k"
                      onClick={() => {
                        setSubjectFilter('all');
                        setClassFilter('all');
                      }}
                    >
                      Clear filters
                    </button>
                    <button
                      type="button"
                      className="cm-ch"
                      onClick={() =>
                        openComposer({
                          subject: subjectFilter !== 'all' ? activeSubjectName : undefined,
                          classOrUni: classFilter !== 'all' ? classFilter : undefined,
                        })
                      }
                    >
                      Create post
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <b>No posts in Commons yet</b>
                  <p style={{ margin: '6px 0 14px' }}>
                    Be the first to share a note, past paper, or exam doubt.
                  </p>
                  <button
                    type="button"
                    className="cm-ch k"
                    onClick={() => openComposer({})}
                  >
                    Create first post
                  </button>
                </>
              )}
            </div>
          ) : (
            <>
              {loadError && (
                <div
                  className="cm-c"
                  style={{
                    marginTop: 14,
                    padding: '12px 16px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <span style={{ fontSize: 13 }}>{loadError}</span>
                  <button
                    type="button"
                    className="cm-ch k"
                    onClick={() => void loadPosts(true, feedTab)}
                  >
                    Retry
                  </button>
                </div>
              )}
              {visibleDisplayedPosts.map((post, idx) => (
                <Fragment key={post.id}>
                  <CommonsPostCardV2
                    post={post}
                    index={idx}
                    currentUserId={user?.uid}
                    isAdmin={isAdmin}
                    isNew={newPostIds.has(post.id)}
                    onOpenPost={handleOpenPost}
                    onOpenImage={handleOpenImage}
                    onTagClick={handleOpenTag}
                    onAuthorClick={handleAuthorClick}
                    onReportPost={(p) => setReportPost(p)}
                    onDeletePost={requestDeletePost}
                    onRequireAuth={requireAuth}
                    onToast={showToast}
                    onUnsaveFromSavedTab={
                      feedTab === 'saved' ? handleUnsaveFromSavedTab : undefined
                    }
                  />

                  {idx === 1 && (
                    <CommonsSuggestionCard
                      ideas={mentorIdeas[0]}
                      onTryIdea={handleTrySuggestion}
                    />
                  )}
                  {idx === 5 && (
                    <CommonsSuggestionCard
                      ideas={mentorIdeas[1]}
                      onTryIdea={handleTrySuggestion}
                    />
                  )}

                  {(idx + 1) % commonsFeedEveryN === 0 && (
                    <AdSlot
                      slotId="commons_feed"
                      instanceKey={`commons-${idx}`}
                      wrapperClassName="mt-3"
                    />
                  )}
                </Fragment>
              ))}

              {/* Infinite scroll sentinel */}
              {hasAnyMore && (
                <div
                  ref={sentinelRef}
                  style={{
                    padding: '20px 0 8px',
                    textAlign: 'center',
                    color: 'var(--cm-mut)',
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  {loadingMore ? 'Loading more posts…' : ''}
                </div>
              )}
            </>
          )}
        </section>

        {/* Subtle Back-to-top pill when scrolled far down */}
        {showBackToTop && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              marginTop: 16,
            }}
          >
            <button
              type="button"
              className="cm-ch"
              onClick={() => scrollPageToTop('smooth')}
              aria-label="Back to top"
            >
              ↑ Back to top
            </button>
          </div>
        )}
      </div>

      {/* 7. FULL-SCREEN POST VIEW */}
      <CommonsPostViewModal
        post={activePostView?.post ?? null}
        allPosts={allKnownPosts}
        jumpToComments={activePostView?.jumpToComments}
        currentUser={
          currentUserPayload
            ? {
                uid: currentUserPayload.uid,
                displayName: currentUserPayload.displayName,
                equippedAvatar:
                  currentUserPayload.equippedAvatar || currentUserPayload.avatarUrl || null,
                frame: currentUserPayload.frame,
              }
            : null
        }
        onClose={() => {
          setPostViewStack([]);
          setActivePostView(null);
        }}
        onSelectPost={handleSelectPostInsideView}
        onPopBackStack={handlePopPostViewStack}
        onOpenImage={handleOpenImage}
        onTagClick={handleOpenTag}
        onAuthorClick={handleAuthorClick}
        onReportPost={(p) => setReportPost(p)}
        onRequireAuth={(reason) => requireAuth(reason)}
        onToast={showToast}
        onCommentCountChange={handleCommentCountChange}
      />

      {/* 8. FULL-SCREEN SEARCH & AI MENTOR */}
      <CommonsSearchSheet
        isOpen={searchOpen}
        initialQuery={searchInitialQuery}
        anchorRef={searchBarRef}
        posts={allKnownPosts}
        currentUserId={user?.uid}
        isAdmin={isAdmin}
        onClose={() => setSearchOpen(false)}
        onOpenPost={(post, jump) => {
          setSearchOpen(false);
          handleOpenPost(post, jump);
        }}
        onOpenImage={handleOpenImage}
        onAuthorClick={(uid) => {
          setSearchOpen(false);
          handleAuthorClick(uid);
        }}
        onPostAsDoubt={handlePostAsDoubtFromSearch}
        onRequireAuth={(reason) => requireAuth(reason)}
        onToast={showToast}
        onReportPost={(p) => setReportPost(p)}
        onDeletePost={requestDeletePost}
      />

      {/* 9. SLIDE-UP NEW POST / NEW STORY SHEET */}
      <CommonsComposerSheet
        isOpen={composerOpen}
        initialState={composerInitial}
        currentUser={currentUserPayload}
        onClose={() => {
          setComposerOpen(false);
          setComposerInitial(null);
        }}
        onOpenPicker={(cfg) => setPickerConfig(cfg)}
        onCreated={handlePostCreated}
        onToast={showToast}
      />

      {/* 10. FULL-SCREEN STORY VIEWER */}
      <CommonsStoryViewer
        stories={stories}
        activeIndex={activeStoryIndex}
        onChangeIndex={setActiveStoryIndex}
        onMarkSeen={markSeen}
        onOpenPost={handleOpenStoryPost}
      />

      {/* 11. BOTTOM-SHEET PICKER (Class/Uni, Subject, Discard, Delete) */}
      <CommonsPickerSheet
        config={pickerConfig}
        onClose={() => setPickerConfig(null)}
        onToast={showToast}
      />

      {/* 12. REPORT MODAL (existing) */}
      <CommonsReportModal
        post={reportPost}
        isOpen={Boolean(reportPost)}
        onClose={() => setReportPost(null)}
        reporterUid={user?.uid || null}
      />

      {/* 13. IMAGE LIGHTBOX */}
      {lightboxImage &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="cm-portal cm-lb"
            role="dialog"
            aria-modal="true"
            aria-label={lightboxImage.alt || 'Image preview'}
            onClick={() => setLightboxImage(null)}
          >
            <img
              src={lightboxImage.url}
              alt={lightboxImage.alt || 'Attachment preview'}
              onClick={(e) => e.stopPropagation()}
            />
          </div>,
          document.body
        )}

      {/* 14. TOAST */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`cm-portal cm-toast ${toastVisible ? 'on' : ''}`}
            role="status"
            aria-live="polite"
          >
            {toastMsg}
          </div>,
          document.body
        )}
    </div>
  );
}

export default CommonsFeedPage;
