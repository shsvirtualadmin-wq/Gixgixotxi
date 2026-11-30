import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useCallback,
  memo,
} from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Flame,
  MessageCircle,
  Users,
  Menu,
  Compass,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useAuthGate } from '@/contexts/AuthGateContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useProfileModal } from '@/contexts/ProfileModalContext';
import { useUnreadMessagesCount } from '@/hooks/useUnreadMessagesCount';
import { getHomeUrl, isUserAuthenticated } from '@/utils/homeUrl';
import { useSmoothMode } from '@/utils/smoothMode';
import { prefetchTabRouteAndData } from '@/lib/routePrefetch';
import {
  markNavTapStart,
  recordNavFirstPaint,
  setOptimisticNavTab,
  syncNavRouteFromRouter,
  useNavStore,
  type BottomNavTabId,
} from '@/lib/navStore';
import { perfMarkStart } from '@/lib/perfMetrics';

type InteractiveTabId = 'commons' | 'home' | 'messages' | 'ai' | 'streaks' | 'crew';

interface InteractiveTabItem {
  id: InteractiveTabId;
  label: string;
  icon: React.ReactNode;
  to?: string;
  onClick?: () => void;
  navStoreId?: BottomNavTabId;
}

const INTERACTIVE_TAB_IDS: InteractiveTabId[] = [
  'commons',
  'home',
  'messages',
  'ai',
  'streaks',
  'crew',
];

const SWIPE_IGNORE_SELECTOR = [
  '.sdn-dock',
  '[data-bottom-nav-container="true"]',
  'input',
  'textarea',
  'select',
  'option',
  '[contenteditable="true"]',
  '[role="slider"]',
  '[role="dialog"]',
  '[aria-modal="true"]',
  '[data-fullscreen-modal="true"]',
  '[data-modal-layer="true"]',
  '[data-swipe-ignore="true"]',
  '[data-swipe-ignore]',
  '.msg-ov',
  '.msg-bsh',
  '.msg-sh',
  '.msg-mv',
  '.msg-mgd',
  '.cm-pv',
  '.cm-sh',
  '.cm-ss',
  '.cm-sv',
  '.cm-mdd',
  '.cm-chs',
  '.cm-sts',
  '.fsm-page',
].join(', ');

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isLowEndHardware(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const mem = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : 8;
  const cores = typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : 8;
  return mem <= 4 || cores <= 4;
}

function isEditableElement(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === 'INPUT') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'range', 'color'].includes(type);
  }
  return tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function shouldIgnoreHorizontalGestureTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest(SWIPE_IGNORE_SELECTOR)) return true;

  // Walk ancestors to avoid hijacking horizontal carousels, chip rails, or code/table scrollers
  let el: HTMLElement | null = target instanceof HTMLElement ? target : target.parentElement;
  while (el && el !== document.body && el !== document.documentElement) {
    if (el.scrollWidth > el.clientWidth + 4) {
      const ox = window.getComputedStyle(el).overflowX;
      if (ox === 'auto' || ox === 'scroll' || ox === 'overlay') {
        return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}

function DashboardBottomNavComponent() {
  const { user, profileLoading, authStatus, isCaptain, isAdmin, isSuperAdmin } = useAuth();
  const { requireAuth } = useAuthGate();
  const { t, isRtl, resolvedLanguage } = useLanguage();
  const { isOpen: isProfileModalOpen } = useProfileModal();
  const unreadMessagesCount = useUnreadMessagesCount();
  const { smoothMode: isSmoothMode } = useSmoothMode();
  const location = useLocation();
  const navigate = useNavigate();

  const navState = useNavStore();
  const activeTabId = navState.activeTabId;
  const isMenuOpen = navState.isMenuOpen;

  const [isExternalModalOpen, setIsExternalModalOpen] = useState(false);
  const lowEndDevice = useMemo(() => isLowEndHardware(), []);

  const isAuthenticated = isUserAuthenticated(user, profileLoading, authStatus);
  const homeUrl = getHomeUrl(user, profileLoading, authStatus);
  const isApprovedCaptain = Boolean(isCaptain || isAdmin || isSuperAdmin);

  // Sync lightweight route store when React Router location changes and record first paint
  useLayoutEffect(() => {
    syncNavRouteFromRouter(location.pathname, isApprovedCaptain);
    recordNavFirstPaint(location.pathname);
  }, [location.pathname, isApprovedCaptain]);

  // Detect any open full-screen external modal across the app and hide the bottom navigation
  useEffect(() => {
    if (typeof document === 'undefined') return;
    let rafId: number | null = null;

    const runModalCheck = () => {
      rafId = null;
      if (document.body.getAttribute('data-hamburger-sheet-open') === 'true') {
        setIsExternalModalOpen((prev) => (prev ? false : prev));
        return;
      }
      if (
        document.body.getAttribute('data-fullscreen-modal-open') === 'true' ||
        document.body.getAttribute('data-pro-checkout-open') === 'true' ||
        document.body.getAttribute('data-modal-open') === 'true' ||
        document.body.getAttribute('data-chat-open') === 'true' ||
        document.body.classList.contains('modal-open')
      ) {
        setIsExternalModalOpen((prev) => (prev ? prev : true));
        return;
      }
      const overlays = document.querySelectorAll<HTMLElement>(
        '[data-fullscreen-modal="true"], [data-modal-layer="true"], [role="dialog"], [aria-modal="true"]'
      );
      const hasActiveModal = Array.from(overlays).some((el) => {
        if (
          el.getAttribute('data-hamburger-sheet') === 'true' ||
          el.classList.contains('pointer-events-none') ||
          el.classList.contains('-z-10') ||
          el.getAttribute('aria-hidden') === 'true'
        ) {
          return false;
        }
        return true;
      });
      setIsExternalModalOpen((prev) => (prev === hasActiveModal ? prev : hasActiveModal));
    };

    const scheduleModalCheck = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(runModalCheck);
    };

    runModalCheck();

    const MODAL_SELECTOR =
      '[data-fullscreen-modal="true"], [data-modal-layer="true"], [role="dialog"], [aria-modal="true"]';

    const nodeMayBeModal = (node: Node): boolean => {
      if (node.nodeType !== 1) return false;
      const el = node as Element;
      if (el.matches?.(MODAL_SELECTOR)) return true;
      return Boolean(el.querySelector?.(MODAL_SELECTOR));
    };

    const bodyAttrObserver = new MutationObserver(scheduleModalCheck);
    bodyAttrObserver.observe(document.body, {
      attributes: true,
      attributeFilter: [
        'data-fullscreen-modal-open',
        'data-pro-checkout-open',
        'data-hamburger-sheet-open',
        'data-modal-open',
        'data-chat-open',
        'class',
      ],
      subtree: false,
    });

    const modalChildObserver = new MutationObserver((mutations) => {
      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];
        for (let j = 0; j < m.addedNodes.length; j++) {
          if (nodeMayBeModal(m.addedNodes[j])) {
            scheduleModalCheck();
            return;
          }
        }
        for (let j = 0; j < m.removedNodes.length; j++) {
          if (nodeMayBeModal(m.removedNodes[j])) {
            scheduleModalCheck();
            return;
          }
        }
      }
    });
    modalChildObserver.observe(document.body, {
      childList: true,
      subtree: false,
    });

    window.addEventListener('boardly:modal-change', scheduleModalCheck);
    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      bodyAttrObserver.disconnect();
      modalChildObserver.disconnect();
      window.removeEventListener('boardly:modal-change', scheduleModalCheck);
    };
  }, [location.pathname, location.search]);

  const isSettingsScreen =
    location.pathname === '/settings' ||
    location.pathname.startsWith('/settings/') ||
    location.pathname === '/dashboard/settings' ||
    location.pathname.startsWith('/dashboard/settings/') ||
    location.pathname === '/dashboard/plan' ||
    location.pathname === '/dashboard/plans' ||
    location.pathname === '/plans' ||
    location.pathname === '/plan' ||
    location.pathname === '/wallet' ||
    location.pathname === '/checkout';

  const searchParams = new URLSearchParams(location.search);
  const isInsideChatScreen =
    /^\/(dashboard\/)?messages\/[^/]+/.test(location.pathname) ||
    ((location.pathname === '/dashboard/messages' || location.pathname === '/messages') &&
      Boolean(searchParams.get('uid') || searchParams.get('conversationId')));

  const isAiScreen =
    location.pathname === '/dashboard/ai' || location.pathname.startsWith('/dashboard/ai/');

  const isProfileScreen =
    /^\/(dashboard\/)?profile(\/|$)/.test(location.pathname) ||
    /^\/u\/[^/]+/.test(location.pathname);

  // Hide bottom bar when the mobile soft keyboard is open
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    let maxHeight = window.innerHeight || 0;

    const evaluateKeyboard = () => {
      const vv = window.visualViewport;
      const layoutH = window.innerHeight || maxHeight;
      if (layoutH > maxHeight) maxHeight = layoutH;
      const activeIsEditable = isEditableElement(document.activeElement);
      if (!activeIsEditable) {
        setIsKeyboardOpen(false);
        return;
      }
      if (vv && vv.height > 0) {
        const baseline = Math.max(layoutH, maxHeight);
        setIsKeyboardOpen(baseline - vv.height > 120);
      } else {
        setIsKeyboardOpen(false);
      }
    };

    const handleFocusIn = () => {
      evaluateKeyboard();
      window.setTimeout(evaluateKeyboard, 180);
    };
    const handleFocusOut = () => {
      window.setTimeout(evaluateKeyboard, 120);
    };

    const vv = window.visualViewport;
    vv?.addEventListener('resize', evaluateKeyboard);
    window.addEventListener('resize', evaluateKeyboard);
    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('focusout', handleFocusOut, true);

    return () => {
      vv?.removeEventListener('resize', evaluateKeyboard);
      window.removeEventListener('resize', evaluateKeyboard);
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('focusout', handleFocusOut, true);
    };
  }, []);

  const shouldHideBottomNav =
    isSettingsScreen ||
    isAiScreen ||
    isInsideChatScreen ||
    isProfileModalOpen ||
    isExternalModalOpen ||
    isMenuOpen ||
    isKeyboardOpen;

  // Keep authenticated users inside /dashboard/* routes so DashboardShell stays mounted and KeepAlive tabs swap in 0ms
  const crewLink = isAuthenticated ? '/dashboard/crew' : '/crew';
  const commonsLink = isAuthenticated ? '/dashboard/commons' : '/commons';

  // Exact 6 interactive tabs in Boardly's order:
  // compass (commons), grid (dashboard), chat (messages), sparkle (AI mentors), flame (streak), people (friends)
  const interactiveTabs: InteractiveTabItem[] = useMemo(
    () => [
      {
        id: 'commons',
        navStoreId: 'commons',
        to: commonsLink,
        label: t('nav.commons'),
        icon: <Compass size={22} strokeWidth={1.8} />,
      },
      {
        id: 'home',
        navStoreId: 'home',
        to: isAuthenticated ? '/dashboard' : homeUrl,
        label: t('nav.dashboard'),
        icon: <LayoutDashboard size={22} strokeWidth={1.8} />,
      },
      isAuthenticated
        ? {
            id: 'messages',
            navStoreId: 'messages',
            to: '/dashboard/messages',
            label: t('nav.messages'),
            icon: <MessageCircle size={22} strokeWidth={1.8} />,
          }
        : {
            id: 'messages',
            navStoreId: 'messages',
            label: t('nav.messages'),
            icon: <MessageCircle size={22} strokeWidth={1.8} />,
            onClick: () => requireAuth(t('nav.messages')),
          },
      isAuthenticated
        ? {
            id: 'ai',
            to: '/dashboard/ai',
            label: t('nav.aiMentors'),
            icon: <Sparkles size={22} strokeWidth={1.8} />,
          }
        : {
            id: 'ai',
            label: t('nav.aiMentors'),
            icon: <Sparkles size={22} strokeWidth={1.8} />,
            onClick: () => requireAuth('chat with Boardly AI Mentors'),
          },
      isAuthenticated
        ? {
            id: 'streaks',
            navStoreId: 'streaks',
            to: '/dashboard/streaks',
            label: t('nav.streak'),
            icon: <Flame size={22} strokeWidth={1.8} />,
          }
        : {
            id: 'streaks',
            navStoreId: 'streaks',
            label: t('nav.streak'),
            icon: <Flame size={22} strokeWidth={1.8} />,
            onClick: () => requireAuth(t('nav.streaks')),
          },
      {
        id: 'crew',
        navStoreId: 'crew',
        to: crewLink,
        label: t('nav.friends'),
        icon: <Users size={22} strokeWidth={1.8} />,
      },
    ],
    [isAuthenticated, homeUrl, commonsLink, crewLink, requireAuth, t]
  );

  // Determine active interactive tab (never the untouchable hamburger 'menu')
  const activeInteractiveTabId: InteractiveTabId | null = useMemo(() => {
    if (isAiScreen) return 'ai';
    if (activeTabId === 'menu') return null;
    return activeTabId as InteractiveTabId;
  }, [activeTabId, isAiScreen]);

  // Real unread badge state (supports shrink-out animation when count drops to 0 + pop/wiggle on increase)
  const [renderedUnread, setRenderedUnread] = useState<number>(unreadMessagesCount);
  const [badgeExiting, setBadgeExiting] = useState<boolean>(false);
  const prevUnreadRef = useRef<number>(unreadMessagesCount);
  const badgeExitTimerRef = useRef<number | null>(null);
  const badgeElRef = useRef<HTMLElement | null>(null);

  const dockRef = useRef<HTMLElement | null>(null);
  const tipRef = useRef<HTMLElement | null>(null);
  const tabBtnRefs = useRef<Record<InteractiveTabId, HTMLButtonElement | null>>({
    commons: null,
    home: null,
    messages: null,
    ai: null,
    streaks: null,
    crew: null,
  });
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);

  // Refs kept fresh for event listeners without re-binding
  const interactiveTabsRef = useRef(interactiveTabs);
  interactiveTabsRef.current = interactiveTabs;

  const activeInteractiveTabIdRef = useRef<InteractiveTabId | null>(activeInteractiveTabId);
  activeInteractiveTabIdRef.current = activeInteractiveTabId;

  const shouldHideRef = useRef(shouldHideBottomNav);
  shouldHideRef.current = shouldHideBottomNav;

  const isProfileScreenRef = useRef(isProfileScreen);
  isProfileScreenRef.current = isProfileScreen;

  const isRtlRef = useRef(isRtl);
  isRtlRef.current = isRtl;

  // Timers & animation refs
  const bumpTimerRef = useRef<number | null>(null);
  const tipTimerRef = useRef<number | null>(null);
  const wheelTimerRef = useRef<number | null>(null);
  const twClearTimerRef = useRef<number | null>(null);
  const skipClickTimeRef = useRef<number>(0);

  // Smooth rAF drag physics state: D = { x, t, v, on, raf }
  const dragPhysicsRef = useRef({
    x: 0,
    t: 0,
    v: 0,
    on: false,
    raf: 0,
  });

  // Pointer drag state on the pill
  const pointerDragRef = useRef<{
    pointerId: number;
    startX: number;
    startId: InteractiveTabId;
    moved: boolean;
    hoverId: InteractiveTabId | null;
    captured: boolean;
  } | null>(null);
  const lastHoverTipIdRef = useRef<InteractiveTabId | null>(null);

  // Page touch swipe state
  const touchSwipeRef = useRef<{
    x: number;
    y: number;
    horizontal: boolean;
    lockedVertical: boolean;
    targetIdx: number;
    progress: number;
  } | null>(null);

  // Desktop horizontal wheel throttle
  const lastWheelTimeRef = useRef<number>(0);

  const getTabButton = useCallback((id: InteractiveTabId): HTMLButtonElement | null => {
    return tabBtnRefs.current[id];
  }, []);

  const getActiveTabIndex = useCallback((): number => {
    const id = activeInteractiveTabIdRef.current;
    if (!id) return 1; // fallback to home when on a menu-originated page
    const idx = INTERACTIVE_TAB_IDS.indexOf(id);
    return idx >= 0 ? idx : 1;
  }, []);

  const clearMagnified = useCallback(() => {
    for (const id of INTERACTIVE_TAB_IDS) {
      tabBtnRefs.current[id]?.classList.remove('mag');
    }
  }, []);

  const showTooltip = useCallback((el: HTMLElement | null, label: string) => {
    const tip = tipRef.current;
    if (!tip || !el) return;
    tip.textContent = label;
    tip.style.setProperty('--tx', `${el.offsetLeft + el.offsetWidth / 2}px`);
    tip.classList.add('on');
    if (tipTimerRef.current !== null) {
      window.clearTimeout(tipTimerRef.current);
    }
    tipTimerRef.current = window.setTimeout(() => {
      tip.classList.remove('on');
      tipTimerRef.current = null;
    }, 1100);
  }, []);

  const bumpIndicator = useCallback((dist: number) => {
    const nav = dockRef.current;
    if (!nav || prefersReducedMotion()) return;
    nav.style.setProperty('--sx', String(1 + Math.min(0.5, dist / 22)));
    nav.style.setProperty('--sy', String(1 - Math.min(0.22, dist / 80)));
    if (bumpTimerRef.current !== null) {
      window.clearTimeout(bumpTimerRef.current);
    }
    bumpTimerRef.current = window.setTimeout(() => {
      nav.style.setProperty('--sx', '1');
      nav.style.setProperty('--sy', '1');
      bumpTimerRef.current = null;
    }, 130);
  }, []);

  const placeIndicator = useCallback(
    (tabId: InteractiveTabId | null, animate: boolean) => {
      const nav = dockRef.current;
      if (!nav) return;
      const targetId = tabId ?? 'home';
      const btn = getTabButton(targetId);
      if (!btn) return;
      const targetX = btn.offsetLeft - 6;
      const oldX = parseFloat(nav.style.getPropertyValue('--x')) || 0;

      if (!animate || prefersReducedMotion()) {
        nav.classList.add('is-instant');
        nav.style.setProperty('--x', `${targetX}px`);
        nav.style.setProperty('--sx', '1');
        nav.style.setProperty('--sy', '1');
        void nav.offsetWidth;
        nav.classList.remove('is-instant');
        return;
      }

      bumpIndicator(Math.abs(targetX - oldX) / 4);
      nav.style.setProperty('--x', `${targetX}px`);
    },
    [bumpIndicator, getTabButton]
  );

  // Smooth rAF easing loop — 30% per frame, smoothed velocity, stretch capped at 28%
  const runDragLoop = useCallback(() => {
    const D = dragPhysicsRef.current;
    const nav = dockRef.current;
    if (!D.on || !nav) return;

    const nx = D.x + (D.t - D.x) * 0.3;
    D.v += (nx - D.x - D.v) * 0.35;
    D.x = nx;

    nav.style.setProperty('--x', `${nx.toFixed(2)}px`);

    if (!prefersReducedMotion()) {
      const sx = 1 + Math.min(0.28, Math.abs(D.v) / 32);
      const sy = 1 - (sx - 1) * 0.6;
      nav.style.setProperty('--sx', sx.toFixed(3));
      nav.style.setProperty('--sy', sy.toFixed(3));
    }

    D.raf = window.requestAnimationFrame(runDragLoop);
  }, []);

  const startDragLoop = useCallback(() => {
    const D = dragPhysicsRef.current;
    const nav = dockRef.current;
    if (!nav) return;
    const curX = parseFloat(nav.style.getPropertyValue('--x')) || 0;
    D.x = curX;
    D.t = curX;
    D.v = 0;
    D.on = true;
    if (D.raf) window.cancelAnimationFrame(D.raf);
    D.raf = window.requestAnimationFrame(runDragLoop);
  }, [runDragLoop]);

  const stopDragLoop = useCallback(() => {
    const D = dragPhysicsRef.current;
    D.on = false;
    if (D.raf) {
      window.cancelAnimationFrame(D.raf);
      D.raf = 0;
    }
    const nav = dockRef.current;
    if (nav) {
      nav.style.setProperty('--sx', '1');
      nav.style.setProperty('--sy', '1');
    }
  }, []);

  const cancelAllDragState = useCallback(() => {
    stopDragLoop();
    pointerDragRef.current = null;
    touchSwipeRef.current = null;
    lastHoverTipIdRef.current = null;
    if (wheelTimerRef.current !== null) {
      window.clearTimeout(wheelTimerRef.current);
      wheelTimerRef.current = null;
    }
    const nav = dockRef.current;
    if (nav) {
      nav.classList.remove('drag');
    }
    clearMagnified();
    placeIndicator(activeInteractiveTabIdRef.current, false);
  }, [stopDragLoop, clearMagnified, placeIndicator]);

  // Trigger real unread count animations: pop + chat icon wiggle on increase, shrink-out on drop to 0
  useEffect(() => {
    const prev = prevUnreadRef.current;
    prevUnreadRef.current = unreadMessagesCount;

    if (badgeExitTimerRef.current !== null) {
      window.clearTimeout(badgeExitTimerRef.current);
      badgeExitTimerRef.current = null;
    }

    if (unreadMessagesCount > 0) {
      setBadgeExiting(false);
      setRenderedUnread(unreadMessagesCount);

      if (unreadMessagesCount > prev && !prefersReducedMotion()) {
        window.requestAnimationFrame(() => {
          const bdg = badgeElRef.current;
          if (bdg) {
            bdg.style.animation = 'none';
            void bdg.offsetWidth;
            bdg.style.animation = '';
          }
          const msgBtn = tabBtnRefs.current.messages;
          if (msgBtn) {
            msgBtn.classList.remove('sdn-hop', 'sdn-wig', 'sdn-tw');
            void msgBtn.offsetWidth;
            msgBtn.classList.add('sdn-wig');
          }
        });
      }
    } else if (prev > 0) {
      if (prefersReducedMotion()) {
        setBadgeExiting(false);
        setRenderedUnread(0);
      } else {
        setBadgeExiting(true);
        badgeExitTimerRef.current = window.setTimeout(() => {
          setBadgeExiting(false);
          setRenderedUnread(0);
          badgeExitTimerRef.current = null;
        }, 320);
      }
    } else {
      setBadgeExiting(false);
      setRenderedUnread(0);
    }
  }, [unreadMessagesCount]);

  // Cancel any active drag cleanly if the bar hides via modal, open chat, or keyboard
  useEffect(() => {
    if (shouldHideBottomNav) {
      cancelAllDragState();
    }
  }, [shouldHideBottomNav, cancelAllDragState]);

  // Initial mount, visibility restore, RTL/language change, and resize placement
  const prevPlacedTabRef = useRef<InteractiveTabId | null>(activeInteractiveTabId);
  const hasPlacedOnceRef = useRef<boolean>(false);

  useLayoutEffect(() => {
    if (shouldHideBottomNav) return;
    const shouldAnimate =
      hasPlacedOnceRef.current &&
      prevPlacedTabRef.current !== activeInteractiveTabId &&
      !dragPhysicsRef.current.on;
    hasPlacedOnceRef.current = true;
    prevPlacedTabRef.current = activeInteractiveTabId;
    placeIndicator(activeInteractiveTabId, shouldAnimate);
  }, [activeInteractiveTabId, shouldHideBottomNav, isRtl, resolvedLanguage, placeIndicator]);

  useEffect(() => {
    const handleResize = () => {
      if (dragPhysicsRef.current.on || shouldHideRef.current) return;
      placeIndicator(activeInteractiveTabIdRef.current, false);
    };
    window.addEventListener('resize', handleResize, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && dockRef.current) {
      ro = new ResizeObserver(handleResize);
      ro.observe(dockRef.current);
    }
    return () => {
      window.removeEventListener('resize', handleResize);
      if (ro) ro.disconnect();
    };
  }, [placeIndicator]);

  // Clean up timers & rAF on unmount
  useEffect(() => {
    const D = dragPhysicsRef.current;
    return () => {
      D.on = false;
      if (D.raf) window.cancelAnimationFrame(D.raf);
      if (bumpTimerRef.current !== null) window.clearTimeout(bumpTimerRef.current);
      if (tipTimerRef.current !== null) window.clearTimeout(tipTimerRef.current);
      if (wheelTimerRef.current !== null) window.clearTimeout(wheelTimerRef.current);
      if (twClearTimerRef.current !== null) window.clearTimeout(twClearTimerRef.current);
      if (badgeExitTimerRef.current !== null) window.clearTimeout(badgeExitTimerRef.current);
    };
  }, []);

  // Commit navigation for one of the 6 interactive tabs
  const commitInteractiveTab = useCallback(
    (tabId: InteractiveTabId) => {
      const item = interactiveTabsRef.current.find((entry) => entry.id === tabId);
      if (!item) return;

      const btn = tabBtnRefs.current[tabId];
      if (btn) {
        if (!prefersReducedMotion()) {
          btn.classList.remove('sdn-hop', 'sdn-wig', 'sdn-tw');
          void btn.offsetWidth;
          if (tabId === 'ai') {
            btn.classList.add('sdn-tw');
            if (twClearTimerRef.current !== null) {
              window.clearTimeout(twClearTimerRef.current);
            }
            twClearTimerRef.current = window.setTimeout(() => {
              btn.classList.remove('sdn-tw');
              twClearTimerRef.current = null;
            }, 850);
          } else {
            btn.classList.add('sdn-hop');
          }
        }
        showTooltip(btn, item.label);
      }

      // Ensure nav stays revealed after tab switch
      document.documentElement.removeAttribute('data-chrome-hidden');
      document.body.classList.remove('nh');

      // Move indicator smoothly (for tabs that remain visible; for AI it slides right before route hides nav)
      prevPlacedTabRef.current = tabId;
      placeIndicator(tabId, true);

      markNavTapStart(tabId);
      perfMarkStart('tab_switch');

      if (item.navStoreId) {
        setOptimisticNavTab(item.navStoreId, false);
        prefetchTabRouteAndData(item.navStoreId, user?.uid);
      } else {
        prefetchTabRouteAndData('ai', user?.uid);
      }

      if (item.onClick) {
        item.onClick();
      } else if (item.to) {
        if (location.pathname !== item.to) {
          navigate(item.to);
        } else {
          recordNavFirstPaint(tabId);
        }
      }
    },
    [location.pathname, navigate, placeIndicator, showTooltip, user?.uid]
  );

  // UNTOUCHABLE Hamburger Settings action — identical to original Boardly implementation
  const handleHamburgerSettingsClick = useCallback(
    (e: React.MouseEvent<HTMLButtonElement> | React.KeyboardEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      markNavTapStart('menu');
      perfMarkStart('menu_open');
      setOptimisticNavTab('menu', false);
      prefetchTabRouteAndData('menu', user?.uid);
      if (location.pathname !== '/settings') {
        navigate('/settings');
      } else {
        recordNavFirstPaint('menu');
      }
    },
    [location.pathname, navigate, user?.uid]
  );

  // Nearest interactive tab helper (strictly ignores hamburger!)
  const findNearestInteractiveTab = useCallback((clientX: number): InteractiveTabId => {
    let bestId: InteractiveTabId = INTERACTIVE_TAB_IDS[0];
    let bestDist = Number.POSITIVE_INFINITY;
    for (const id of INTERACTIVE_TAB_IDS) {
      const btn = tabBtnRefs.current[id];
      if (!btn) continue;
      const r = btn.getBoundingClientRect();
      const d = Math.abs(clientX - (r.left + r.width / 2));
      if (d < bestDist) {
        bestDist = d;
        bestId = id;
      }
    }
    return bestId;
  }, []);

  // Follow pointer in unscaled local bar coordinates (zero vibration / jitter)
  const followPointer = useCallback(
    (clientX: number): InteractiveTabId => {
      const nav = dockRef.current;
      const firstBtn = tabBtnRefs.current[INTERACTIVE_TAB_IDS[0]];
      const lastBtn = tabBtnRefs.current[INTERACTIVE_TAB_IDS[INTERACTIVE_TAB_IDS.length - 1]];
      if (!nav || !firstBtn || !lastBtn) return INTERACTIVE_TAB_IDS[0];

      const r = nav.getBoundingClientRect();
      const scale = r.width / nav.offsetWidth || 1;
      const localX = (clientX - (r.left + r.width / 2)) / scale + nav.offsetWidth / 2 - 27;

      const x0 = firstBtn.offsetLeft - 6;
      const x1 = lastBtn.offsetLeft - 6;
      const minX = Math.min(x0, x1);
      const maxX = Math.max(x0, x1);

      const D = dragPhysicsRef.current;
      if (!D.on) startDragLoop();
      D.t = Math.max(minX, Math.min(maxX, localX));

      const nearestId = findNearestInteractiveTab(clientX);
      for (const id of INTERACTIVE_TAB_IDS) {
        tabBtnRefs.current[id]?.classList.toggle('mag', id === nearestId);
      }

      if (lastHoverTipIdRef.current !== nearestId) {
        lastHoverTipIdRef.current = nearestId;
        const item = interactiveTabsRef.current.find((entry) => entry.id === nearestId);
        const btn = tabBtnRefs.current[nearestId];
        if (item && btn) {
          showTooltip(btn, item.label);
          prefetchTabRouteAndData(item.navStoreId ?? 'ai', user?.uid);
        }
      }

      return nearestId;
    },
    [findNearestInteractiveTab, showTooltip, startDragLoop, user?.uid]
  );

  // Pointer handlers on the floating pill (strictly ignore the untouchable hamburger!)
  const handleDockPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    if (e.button > 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('.sdn-hb')) return; // NEVER drag from hamburger
    const tabBtn = target?.closest<HTMLButtonElement>('button.sdn-t');
    if (!tabBtn) return;

    const tabId = tabBtn.dataset.t as InteractiveTabId | undefined;
    if (!tabId || !INTERACTIVE_TAB_IDS.includes(tabId)) return;

    const item = interactiveTabsRef.current.find((entry) => entry.id === tabId);
    if (item) {
      prefetchTabRouteAndData(item.navStoreId ?? 'ai', user?.uid);
    }

    let captured = false;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
      captured = true;
    } catch {
      // ignore pointer capture issues
    }

    pointerDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startId: tabId,
      moved: false,
      hoverId: null,
      captured,
    };
  };

  const handleDockPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const dr = pointerDragRef.current;
    if (!dr || dr.pointerId !== e.pointerId) return;

    if (!dr.moved && Math.abs(e.clientX - dr.startX) > 6) {
      dr.moved = true;
      dockRef.current?.classList.add('drag');
    }

    if (dr.moved) {
      dr.hoverId = followPointer(e.clientX);
    }
  };

  const handleDockPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    const dr = pointerDragRef.current;
    if (!dr || dr.pointerId !== e.pointerId) return;

    pointerDragRef.current = null;
    skipClickTimeRef.current = Date.now();
    stopDragLoop();
    dockRef.current?.classList.remove('drag');
    clearMagnified();
    lastHoverTipIdRef.current = null;

    if (dr.captured) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
    }

    const targetId = dr.moved && dr.hoverId ? dr.hoverId : dr.startId;
    commitInteractiveTab(targetId);
  };

  const handleDockPointerCancel = (e: React.PointerEvent<HTMLElement>) => {
    const dr = pointerDragRef.current;
    if (!dr || dr.pointerId !== e.pointerId) return;

    pointerDragRef.current = null;
    stopDragLoop();
    dockRef.current?.classList.remove('drag');
    clearMagnified();
    lastHoverTipIdRef.current = null;

    if (dr.captured) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
    }

    placeIndicator(activeInteractiveTabIdRef.current, true);
  };

  // Global page horizontal swipe (touch) + sideways trackpad wheel (desktop)
  // Moves ONLY across the 6 interactive tabs — NEVER onto the hamburger!
  useEffect(() => {
    const canSwipeOrWheel = (): boolean => {
      if (shouldHideRef.current) return false;
      if (isProfileScreenRef.current) return false;
      if (pointerDragRef.current) return false;
      return true;
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (!canSwipeOrWheel() || e.touches.length !== 1) return;
      if (shouldIgnoreHorizontalGestureTarget(e.target)) return;
      const t0 = e.touches[0];
      touchSwipeRef.current = {
        x: t0.clientX,
        y: t0.clientY,
        horizontal: false,
        lockedVertical: false,
        targetIdx: getActiveTabIndex(),
        progress: 0,
      };
    };

    const handleTouchMove = (e: TouchEvent) => {
      const ts = touchSwipeRef.current;
      if (!ts || e.touches.length !== 1) return;
      if (!canSwipeOrWheel()) {
        cancelAllDragState();
        return;
      }

      const t0 = e.touches[0];
      const dx = t0.clientX - ts.x;
      const dy = t0.clientY - ts.y;

      if (!ts.horizontal) {
        if (ts.lockedVertical) return;
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
          ts.lockedVertical = true;
          return;
        }
        if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          ts.horizontal = true;
          dockRef.current?.classList.add('drag');
        }
      }

      if (ts.horizontal) {
        const i = getActiveTabIndex();
        const step = dx < 0 ? (isRtlRef.current ? -1 : 1) : isRtlRef.current ? 1 : -1;
        const j = Math.max(0, Math.min(INTERACTIVE_TAB_IDS.length - 1, i + step));
        const p = Math.min(1, Math.abs(dx) / 140);

        const fromBtn = tabBtnRefs.current[INTERACTIVE_TAB_IDS[i]];
        const toBtn = tabBtnRefs.current[INTERACTIVE_TAB_IDS[j]];
        if (!fromBtn || !toBtn) return;

        const a = fromBtn.offsetLeft - 6;
        const b = toBtn.offsetLeft - 6;
        ts.targetIdx = j;
        ts.progress = p;

        const D = dragPhysicsRef.current;
        if (!D.on) startDragLoop();
        D.t = a + (b - a) * p;

        const magIdx = p > 0.5 ? j : i;
        const magId = INTERACTIVE_TAB_IDS[magIdx];
        for (const id of INTERACTIVE_TAB_IDS) {
          tabBtnRefs.current[id]?.classList.toggle('mag', id === magId);
        }
      }
    };

    const finishTouchSwipe = (cancelled: boolean) => {
      const ts = touchSwipeRef.current;
      if (!ts) return;
      touchSwipeRef.current = null;
      if (!ts.horizontal) return;

      stopDragLoop();
      dockRef.current?.classList.remove('drag');
      clearMagnified();

      const curIdx = getActiveTabIndex();
      if (!cancelled && ts.progress > 0.45 && ts.targetIdx !== curIdx) {
        commitInteractiveTab(INTERACTIVE_TAB_IDS[ts.targetIdx]);
      } else {
        placeIndicator(activeInteractiveTabIdRef.current, true);
      }
    };

    const handleTouchEnd = () => finishTouchSwipe(false);
    const handleTouchCancel = () => finishTouchSwipe(true);

    const handleWheel = (e: WheelEvent) => {
      if (!canSwipeOrWheel()) return;
      if (
        Math.abs(e.deltaX) <= Math.abs(e.deltaY) ||
        Math.abs(e.deltaX) < 25 ||
        Date.now() - lastWheelTimeRef.current < 700
      ) {
        return;
      }
      if (shouldIgnoreHorizontalGestureTarget(e.target)) return;

      const i = getActiveTabIndex();
      const step = e.deltaX > 0 ? (isRtlRef.current ? -1 : 1) : isRtlRef.current ? 1 : -1;
      const j = Math.max(0, Math.min(INTERACTIVE_TAB_IDS.length - 1, i + step));
      if (j === i) return;

      lastWheelTimeRef.current = Date.now();
      const targetId = INTERACTIVE_TAB_IDS[j];
      const targetBtn = tabBtnRefs.current[targetId];
      const nav = dockRef.current;
      if (!nav || !targetBtn) return;

      nav.classList.add('drag');
      targetBtn.classList.add('mag');

      if (wheelTimerRef.current !== null) {
        window.clearTimeout(wheelTimerRef.current);
      }
      wheelTimerRef.current = window.setTimeout(() => {
        wheelTimerRef.current = null;
        nav.classList.remove('drag');
        targetBtn.classList.remove('mag');
        commitInteractiveTab(targetId);
      }, 260);
    };

    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', handleTouchCancel, { passive: true });
    window.addEventListener('wheel', handleWheel, { passive: true });

    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchCancel);
      window.removeEventListener('wheel', handleWheel);
    };
  }, [
    cancelAllDragState,
    clearMagnified,
    commitInteractiveTab,
    getActiveTabIndex,
    placeIndicator,
    startDragLoop,
    stopDragLoop,
  ]);

  // Keyboard navigation across all 6 tabs + hamburger
  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const totalFocusable = INTERACTIVE_TAB_IDS.length + 1; // 6 tabs + hamburger
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      if (index < INTERACTIVE_TAB_IDS.length) {
        commitInteractiveTab(INTERACTIVE_TAB_IDS[index]);
      } else {
        handleHamburgerSettingsClick(e);
      }
      return;
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const step = e.key === 'ArrowRight' ? (isRtl ? -1 : 1) : isRtl ? 1 : -1;
      const nextIdx = (index + step + totalFocusable) % totalFocusable;
      if (nextIdx < INTERACTIVE_TAB_IDS.length) {
        tabBtnRefs.current[INTERACTIVE_TAB_IDS[nextIdx]]?.focus();
      } else {
        menuBtnRef.current?.focus();
      }
    }
  };

  const stopEventPropagation = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const showBadge = renderedUnread > 0 || badgeExiting;
  const formattedBadge = renderedUnread > 99 ? '99+' : String(renderedUnread);

  const navBarElement = (
    <div
      data-bottom-nav-wrapper="true"
      aria-hidden={shouldHideBottomNav}
      hidden={shouldHideBottomNav}
      style={shouldHideBottomNav ? { display: 'none' } : undefined}
      className={`sdn-dock-wrap ${lowEndDevice || isSmoothMode ? 'low-fx' : ''} ${
        shouldHideBottomNav ? 'invisible hidden' : ''
      }`}
    >
        <nav
          ref={dockRef}
          data-bottom-nav-container="true"
          role="tablist"
          aria-label="Student Dashboard Navigation"
          inert={shouldHideBottomNav ? ('' as unknown as boolean) : undefined}
          aria-hidden={shouldHideBottomNav}
          hidden={shouldHideBottomNav}
          style={shouldHideBottomNav ? { display: 'none' } : undefined}
          onMouseDown={stopEventPropagation}
          onTouchStart={stopEventPropagation}
          onTouchEnd={stopEventPropagation}
          onPointerDown={handleDockPointerDown}
          onPointerMove={handleDockPointerMove}
          onPointerUp={handleDockPointerUp}
          onPointerCancel={handleDockPointerCancel}
          className={`sdn-dock ${lowEndDevice || isSmoothMode ? 'low-fx' : ''} ${
            activeInteractiveTabId === null ? 'ind-hidden' : ''
          } ${
            shouldHideBottomNav ? 'pointer-events-none invisible hidden' : 'pointer-events-auto'
          }`}
        >
          {/* Single-piece red glass indicator (never split, never moves onto hamburger) */}
          <span className="sdn-ind" aria-hidden="true" />

          {interactiveTabs.map((item, index) => {
            const isSelected = activeInteractiveTabId === item.id;
            const isAiTab = item.id === 'ai';
            const isMessagesTab = item.id === 'messages';

            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                tabIndex={0}
                data-t={item.id}
                data-nav-tab={item.id}
                data-ai-nav-fab={isAiTab ? 'true' : undefined}
                data-testid={isAiTab ? 'bottom-nav-ai-fab' : undefined}
                ref={(el) => {
                  tabBtnRefs.current[item.id] = el;
                }}
                aria-selected={isSelected}
                aria-label={item.label}
                title={item.label}
                style={{ '--i': index } as React.CSSProperties}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
                onTouchStart={(e) => {
                  e.stopPropagation();
                  prefetchTabRouteAndData(item.navStoreId ?? 'ai', user?.uid);
                }}
                onMouseEnter={() => {
                  prefetchTabRouteAndData(item.navStoreId ?? 'ai', user?.uid);
                }}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (Date.now() - skipClickTimeRef.current < 400) {
                    return;
                  }
                  commitInteractiveTab(item.id);
                }}
                className={`sdn-t sdn-tab-btn pointer-events-auto ${isSelected ? 'on is-active' : ''}`}
              >
                {item.icon}
                {isMessagesTab && showBadge && (
                  <b
                    ref={badgeElRef}
                    className={`sdn-bdg ${badgeExiting ? 'off' : 'pulse'}`}
                    aria-label={`${renderedUnread} unread`}
                  >
                    {formattedBadge}
                  </b>
                )}
                <span className="sr-only">{item.label}</span>
              </button>
            );
          })}

          {/* 1px separator isolating the untouchable hamburger */}
          <span className="sdn-sep" aria-hidden="true" />

          {/* UNTOUCHABLE HAMBURGER: opens original Settings directly, never selectable by indicator/drag/swipe */}
          <button
            data-nav-tab="menu"
            ref={menuBtnRef}
            type="button"
            role="tab"
            tabIndex={0}
            aria-selected={activeTabId === 'menu'}
            aria-label={t('nav.menu')}
            title={t('nav.menu')}
            style={{ '--i': 7 } as React.CSSProperties}
            onKeyDown={(e) => handleTabKeyDown(e, INTERACTIVE_TAB_IDS.length)}
            onTouchStart={(e) => {
              e.stopPropagation();
              prefetchTabRouteAndData('menu', user?.uid);
            }}
            onMouseEnter={() => {
              prefetchTabRouteAndData('menu', user?.uid);
            }}
            onClick={handleHamburgerSettingsClick}
            className="sdn-hb sdn-tab-btn pointer-events-auto"
          >
            <Menu size={22} strokeWidth={2} />
            <span className="sr-only">{t('nav.menu')}</span>
          </button>

          {/* Floating label tooltip bubble */}
          <em ref={tipRef} className="sdn-tip" aria-hidden="true" />
      </nav>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(navBarElement, document.body)
    : navBarElement;
}

export const DashboardBottomNav = memo(DashboardBottomNavComponent, () => true);
export default DashboardBottomNav;
