import { useBodyScrollLock } from '@/utils/scrollLock';
import './quickMenu.css';
import { DashboardMorePanel } from './DashboardMorePanel';
import { getDisplayName, getUsernameHandle } from '@/utils/displayName';
import { AiMentorIcon } from '@/components/ai/AiMentorIcon';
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
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Flame,
  Menu,
  Calculator,
  UserRound, Settings, Trophy, Gift, BookOpen, Bookmark, X, GraduationCap,
  Compass,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useAuthGate } from '@/contexts/AuthGateContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useProfileModal } from '@/contexts/ProfileModalContext';
import { getHomeUrl, isUserAuthenticated } from '@/utils/homeUrl';
import { useSmoothMode } from '@/utils/smoothMode';
import { prefetchTabRouteAndData, warmStudentRoute } from '@/lib/routePrefetch';
import {
  markNavTapStart,
  recordNavFirstPaint,
  setOptimisticNavTab,
  syncNavRouteFromRouter,
  useNavStore,
  type BottomNavTabId,
} from '@/lib/navStore';
import { perfMarkStart } from '@/lib/perfMetrics';
import {
  buildStudentNavItems,
  STUDENT_NAV_ORDER,
  type StudentNavItemId,
} from '@/config/studentNav';

type InteractiveTabId = StudentNavItemId;

interface InteractiveTabItem {
  id: InteractiveTabId;
  label: string;
  icon: React.ReactNode;
  to?: string;
  onClick?: () => void;
  navStoreId?: BottomNavTabId;
}

const INTERACTIVE_TAB_IDS: InteractiveTabId[] = [...STUDENT_NAV_ORDER];

function getBottomNavIcon(id: InteractiveTabId): React.ReactNode {
  switch (id) {
    case 'commons':
      return <Compass size={22} strokeWidth={1.8} />;
    case 'home':
      return <LayoutDashboard size={22} strokeWidth={1.8} />;
    case 'ai':
      return <AiMentorIcon size={24} />;
    case 'aggregate':
      return <Calculator size={22} strokeWidth={1.8} />;
    case 'streaks':
      return <Flame size={22} strokeWidth={1.8} />;
  }
}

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

function prefersReducedMotion(dock: HTMLElement | null): boolean {
  if (typeof window === 'undefined') return true;
  if (dock?.classList.contains('low-fx') ||
      document.documentElement.matches('.smooth-mode, [data-smooth-mode="true"], .low-fx, [data-low-fx="true"]')) return true;
  if (!window.matchMedia) return false;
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

function DashboardBottomNavComponent({ withinDashboard = false }: { withinDashboard?: boolean }) {
  const { user, profile, profileLoading, authStatus, isGuest, isCaptain, isAdmin, isSuperAdmin } = useAuth();
  const { requireAuth } = useAuthGate();
  const { t, isRtl, resolvedLanguage } = useLanguage();
  const { isOpen: isProfileModalOpen } = useProfileModal();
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
          el.matches('dialog:not([open]), [hidden]') ||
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
    let focusTimer: number | undefined;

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
      window.clearTimeout(focusTimer);
      focusTimer = window.setTimeout(evaluateKeyboard, 180);
    };
    const handleFocusOut = () => {
      window.clearTimeout(focusTimer);
      focusTimer = window.setTimeout(evaluateKeyboard, 120);
    };

    const vv = window.visualViewport;
    vv?.addEventListener('resize', evaluateKeyboard);
    window.addEventListener('resize', evaluateKeyboard);
    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('focusout', handleFocusOut, true);

    return () => {
      window.clearTimeout(focusTimer);
      vv?.removeEventListener('resize', evaluateKeyboard);
      window.removeEventListener('resize', evaluateKeyboard);
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('focusout', handleFocusOut, true);
    };
  }, []);

  const shouldHideBottomNav =
    isSettingsScreen ||
    (isAiScreen && !isGuest) ||
    isProfileModalOpen ||
    isExternalModalOpen ||
    isMenuOpen ||
    isKeyboardOpen;

  // Exact interactive destinations from the shared studentNav config (single source of truth with DashboardSidebar)
  const interactiveTabs: InteractiveTabItem[] = useMemo(
    () =>
      buildStudentNavItems({ isAuthenticated, homeUrl, t, requireAuth }).map((item) => ({
        id: item.id,
        navStoreId: item.navStoreId,
        to: item.to,
        label: item.label,
        onClick: item.onClick,
        icon: getBottomNavIcon(item.id),
      })),
    [isAuthenticated, homeUrl, requireAuth, t]
  );

  // Determine active interactive tab (never the untouchable hamburger 'menu')
  const activeInteractiveTabId: InteractiveTabId | null = useMemo(() => {
    if (isAiScreen) return 'ai';
    if (activeTabId === 'menu') return null;
    return activeTabId as InteractiveTabId;
  }, [activeTabId, isAiScreen]);

  const dockRef = useRef<HTMLElement | null>(null);
  const setDockRef = useCallback((node: HTMLElement | null) => {
    dockRef.current = node;
    node?.toggleAttribute('inert', shouldHideBottomNav);
  }, [shouldHideBottomNav]);
  const tipRef = useRef<HTMLElement | null>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const tabBtnRefs = useRef<Record<InteractiveTabId, HTMLButtonElement | null>>({
    commons: null,
    home: null,
    ai: null,
    streaks: null,
    aggregate: null,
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
  const instantPlacementFrame = useRef<number | null>(null);
  const tipTimerRef = useRef<number | null>(null);
  const handledPointer = useRef<number | null>(null);

  // Coalesce touch/pointer moves into at most one indicator write per frame.
  const dragFrame = useRef({ target: 0, raf: 0 });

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
    target: EventTarget | null;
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

  const placeIndicator = useCallback(
    (tabId: InteractiveTabId | null, animate: boolean) => {
      const nav = dockRef.current;
      const btn = getTabButton(tabId ?? 'home');
      const indicator = indicatorRef.current;
      if (!nav || !btn || !indicator) return;
      const targetX = `${btn.offsetLeft - indicator.offsetLeft}px`;

      // React and ResizeObserver can repeat the optimistic destination.
      // Don't switch off a glide that's already heading there.
      if (indicator.style.getPropertyValue('--x') === targetX) return;

      if (instantPlacementFrame.current !== null) {
        window.cancelAnimationFrame(instantPlacementFrame.current);
        instantPlacementFrame.current = null;
      }
      if (!animate || prefersReducedMotion(nav)) {
        nav.classList.add('is-instant');
        instantPlacementFrame.current = window.requestAnimationFrame(() => {
          instantPlacementFrame.current = window.requestAnimationFrame(() => {
            instantPlacementFrame.current = null;
            nav.classList.remove('is-instant');
          });
        });
      } else {
        nav.classList.remove('is-instant');
      }
      indicator.style.setProperty('--x', targetX);
    },
    [getTabButton]
  );

  const queueDragPosition = useCallback((target: number) => {
    const frame = dragFrame.current;
    frame.target = target;
    if (frame.raf) return;
    frame.raf = window.requestAnimationFrame(() => {
      frame.raf = 0;
      indicatorRef.current?.style.setProperty('--x', `${frame.target}px`);
    });
  }, []);

  const stopDragLoop = useCallback(() => {
    const frame = dragFrame.current;
    if (frame.raf) window.cancelAnimationFrame(frame.raf);
    frame.raf = 0;
  }, []);

  const cancelAllDragState = useCallback(() => {
    stopDragLoop();
    const pressedTab = pointerDragRef.current?.startId;
    if (pressedTab) tabBtnRefs.current[pressedTab]?.removeAttribute('data-nav-pressed');
    pointerDragRef.current = null;
    touchSwipeRef.current = null;
    lastHoverTipIdRef.current = null;
    const nav = dockRef.current;
    if (nav) {
      nav.classList.remove('drag');
    }
    clearMagnified();
    placeIndicator(activeInteractiveTabIdRef.current, false);
  }, [stopDragLoop, clearMagnified, placeIndicator]);

  // Cancel any active drag cleanly if the bar hides via modal or keyboard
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
      !dockRef.current?.classList.contains('drag');
    hasPlacedOnceRef.current = true;
    prevPlacedTabRef.current = activeInteractiveTabId;
    placeIndicator(activeInteractiveTabId, shouldAnimate);
  }, [activeInteractiveTabId, shouldHideBottomNav, isRtl, resolvedLanguage, placeIndicator]);

  useEffect(() => {
    const handleResize = () => {
      if (dockRef.current?.classList.contains('drag') || shouldHideRef.current) return;
      placeIndicator(prevPlacedTabRef.current, false);
    };
    // The mobile address bar resizes the viewport repeatedly during a swipe.
    // Only the dock's own dimensions affect indicator placement.
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && dockRef.current) {
      ro = new ResizeObserver(handleResize);
      ro.observe(dockRef.current);
    } else {
      window.addEventListener('resize', handleResize, { passive: true });
    }
    return () => {
      window.removeEventListener('resize', handleResize);
      if (ro) ro.disconnect();
    };
  }, [placeIndicator]);

  // Clean up timers & rAF on unmount
  useEffect(() => {
    return () => {
      stopDragLoop();
      if (instantPlacementFrame.current !== null) window.cancelAnimationFrame(instantPlacementFrame.current);
      if (tipTimerRef.current !== null) window.clearTimeout(tipTimerRef.current);
    };
  }, [stopDragLoop]);

  // Commit navigation for one of the interactive destinations
  const commitInteractiveTab = useCallback(
    (tabId: InteractiveTabId) => {
      const item = interactiveTabsRef.current.find((entry) => entry.id === tabId);
      if (!item) return;

      const btn = tabBtnRefs.current[tabId];
      const canHover = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
      if (btn && canHover) showTooltip(btn, item.label);

      // Ensure nav stays revealed after tab switch
      document.documentElement.removeAttribute('data-chrome-hidden');
      document.body.classList.remove('nh');

      markNavTapStart(tabId);
      perfMarkStart('tab_switch');

      if (item.navStoreId) {
        setOptimisticNavTab(item.navStoreId, false);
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
    [location.pathname, navigate, showTooltip]
  );

  const quickMenu = useRef<HTMLDialogElement>(null);
  const quickMenuCloseTimer = useRef<number>();
  const [quickOpen, setQuickOpen] = useState(false);
  const useDashboardMore = withinDashboard && authStatus === 'authenticated' && !isGuest;
  const quickMenuLabel = useDashboardMore ? t('nav.more') : t('nav.menu');
  const finishQuickMenuClose = () => {
    window.clearTimeout(quickMenuCloseTimer.current);
    quickMenuCloseTimer.current = undefined;
    const dialog = quickMenu.current;
    if (dialog?.open) dialog.close();
    if (dialog) delete dialog.dataset.closing;
  };
  const dismissQuickMenu = (dragOffset = 0) => {
    const dialog = quickMenu.current;
    if (!dialog?.open || dialog.dataset.closing === 'true') return;
    if (!useDashboardMore || prefersReducedMotion(dockRef.current)) {
      finishQuickMenuClose();
      return;
    }
    dialog.style.setProperty('--boardly-menu-dismiss-from', `${dragOffset}px`);
    dialog.dataset.closing = 'true';
    quickMenuCloseTimer.current = window.setTimeout(finishQuickMenuClose, 380);
  };
  useEffect(() => () => window.clearTimeout(quickMenuCloseTimer.current), []);
  useBodyScrollLock(quickOpen, 'student-quick-menu');
  useEffect(() => {
    if (quickMenu.current?.open) quickMenu.current.close();
    window.clearTimeout(quickMenuCloseTimer.current);
  }, [location.key]);
  const openQuickMenu = (event: React.MouseEvent<HTMLButtonElement> | React.KeyboardEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const dialog = quickMenu.current;
    if (!dialog || dialog.open) return;
    delete dialog.dataset.closing;
    dialog.showModal();
    setQuickOpen(true);
    window.dispatchEvent(new Event('boardly:modal-change'));
  };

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
      const indicator = indicatorRef.current;
      const indicatorLeft = indicator?.offsetLeft ?? 0;
      const halfWidth = (indicator?.offsetWidth ?? firstBtn.offsetWidth) / 2;
      const localX = (clientX - r.left) / scale - indicatorLeft - halfWidth;

      const x0 = firstBtn.offsetLeft - indicatorLeft;
      const x1 = lastBtn.offsetLeft - indicatorLeft;
      const minX = Math.min(x0, x1);
      const maxX = Math.max(x0, x1);

      queueDragPosition(Math.max(minX, Math.min(maxX, localX)));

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
        }
      }

      return nearestId;
    },
    [findNearestInteractiveTab, showTooltip, queueDragPosition]
  );

  // Pointer handlers on the floating pill (strictly ignore the untouchable hamburger!)
  const handleDockPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    if (!e.isPrimary || e.button > 0 || pointerDragRef.current) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('.sdn-hb')) return; // NEVER drag from hamburger
    const tabBtn = target?.closest<HTMLButtonElement>('button.sdn-t');
    if (!tabBtn) return;

    const tabId = tabBtn.dataset.t as InteractiveTabId | undefined;
    if (!tabId || !INTERACTIVE_TAB_IDS.includes(tabId)) return;

    handledPointer.current = null;
    tabBtn.setAttribute('data-nav-pressed', 'true');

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
      tabBtnRefs.current[dr.startId]?.removeAttribute('data-nav-pressed');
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

    tabBtnRefs.current[dr.startId]?.removeAttribute('data-nav-pressed');
    pointerDragRef.current = null;
    handledPointer.current = e.pointerId;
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

    tabBtnRefs.current[dr.startId]?.removeAttribute('data-nav-pressed');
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
  // Moves ONLY across the interactive destinations — NEVER onto the hamburger!
  useEffect(() => {
    const canSwipeOrWheel = (): boolean => {
      if (typeof window !== 'undefined' && window.innerWidth >= 1024) return false;
      if (shouldHideRef.current) return false;
      if (isProfileScreenRef.current) return false;
      if (pointerDragRef.current) return false;
      return true;
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (!canSwipeOrWheel() || e.touches.length !== 1) return;
      const t0 = e.touches[0];
      touchSwipeRef.current = {
        x: t0.clientX,
        y: t0.clientY,
        target: e.target,
        horizontal: false,
        lockedVertical: false,
        targetIdx: getActiveTabIndex(),
        progress: 0,
      };
    };

    const handleTouchMove = (e: TouchEvent) => {
      const ts = touchSwipeRef.current;
      if (!ts || ts.lockedVertical || e.touches.length !== 1) return;
      if (!canSwipeOrWheel()) {
        cancelAllDragState();
        return;
      }

      const t0 = e.touches[0];
      const dx = t0.clientX - ts.x;
      const dy = t0.clientY - ts.y;

      if (!ts.horizontal) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
          ts.lockedVertical = true;
          return;
        }
        if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          // Resolve scrollable ancestors only after a gesture actually turns horizontal.
          if (shouldIgnoreHorizontalGestureTarget(ts.target)) {
            touchSwipeRef.current = null;
            return;
          }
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

        const indicatorLeft = indicatorRef.current?.offsetLeft ?? 0;
        const a = fromBtn.offsetLeft - indicatorLeft;
        const b = toBtn.offsetLeft - indicatorLeft;
        ts.targetIdx = j;
        ts.progress = p;

        queueDragPosition(a + (b - a) * p);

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
      commitInteractiveTab(INTERACTIVE_TAB_IDS[j]);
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
    queueDragPosition,
    stopDragLoop,
  ]);

  // Keyboard navigation across all destinations + hamburger
  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const totalFocusable = INTERACTIVE_TAB_IDS.length + 1;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      if (index < INTERACTIVE_TAB_IDS.length) {
        commitInteractiveTab(INTERACTIVE_TAB_IDS[index]);
      } else {
        openQuickMenu(e);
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

  const navBarElement = (
    <>
    <dialog ref={quickMenu}
      className={`student-quick-menu${useDashboardMore ? ' dashboard-more-sheet' : ''}`}
      aria-label={quickMenuLabel}
      onClose={event => {
        if (event.currentTarget.open) return;
        delete event.currentTarget.dataset.closing;
        delete event.currentTarget.dataset.dragging;
        event.currentTarget.style.removeProperty('--boardly-menu-drag-y');
        event.currentTarget.style.removeProperty('--boardly-menu-dismiss-from');
        window.clearTimeout(quickMenuCloseTimer.current);
        setQuickOpen(false);
        window.dispatchEvent(new Event('boardly:modal-change'));
      }}
      onCancel={event => { if (useDashboardMore) { event.preventDefault(); dismissQuickMenu(); } }}
      onAnimationEnd={event => {
        if (event.target === event.currentTarget && event.animationName === 'boardly-dashboard-sheet-out') finishQuickMenuClose();
      }}
      onClick={event => { if (event.target === event.currentTarget) dismissQuickMenu(); }}>
      {useDashboardMore ? (
        <DashboardMorePanel
          name={getDisplayName({ display_name: profile?.display_name ?? user?.displayName, username: profile?.username }, '')}
          handle={getUsernameHandle({ username: profile?.username })}
          avatarUser={profile ? { ...profile, uid: user?.uid ?? profile.uid } : { uid: user?.uid }}
          pathname={location.pathname}
          isOpen={quickOpen}
          onClose={dismissQuickMenu}
          onNavigate={finishQuickMenuClose}
          onWarm={warmStudentRoute}
        />
      ) : <div>
        <header><strong>{t('nav.menu')}</strong>
          <button type="button" aria-label={t('common.close')} onClick={() => quickMenu.current?.close()}><span className="boardly-close-word" aria-hidden="true">{t('common.close')}</span></button>
        </header>
        <nav aria-label={t('nav.menu')}>
          {([
            [isAuthenticated && !isGuest ? '/profile' : '/login', isAuthenticated && !isGuest ? t('profile.title') : 'Sign in', UserRound, 'profile'],
            ['/settings', t('nav.settings'), Settings, 'settings'],
            [isAuthenticated && !isGuest ? '/dashboard/arena?tab=mock-exams' : '/grand-line', t('nav.grandLine'), Compass, ''],
            ['/practice', t('nav.practice'), GraduationCap, 'practice'],
            ['/formulas', t('nav.formulas'), BookOpen, ''],
            ['/bookmarks', t('nav.bookmarks'), Bookmark, ''],
            ['/leaderboard', t('grandLine.leaderboard'), Trophy, ''],
            ['/rewards', t('nav.rewards'), Gift, 'rewards'],
          ] as const).map(([to, label, Icon, route]) => (
            <Link key={to} to={to} aria-current={location.pathname === to.split('?')[0] ? 'page' : undefined}
              onPointerDown={() => { if (route) warmStudentRoute(route); }}
              onClick={() => quickMenu.current?.close()}>
              <Icon size={20} aria-hidden="true" />{label}
            </Link>
          ))}
        </nav>
      </div>}
    </dialog>
    <div
      data-bottom-nav-wrapper="true"
      data-scroll-hide-bottom="true"
      aria-hidden={shouldHideBottomNav}
      hidden={shouldHideBottomNav}
      style={shouldHideBottomNav ? { display: 'none' } : undefined}
      className={`sdn-dock-wrap ${
        shouldHideBottomNav ? 'invisible hidden' : ''
      }`}
    >
        <nav
          ref={setDockRef}
          data-bottom-nav-container="true"
          aria-label="Student Dashboard Navigation"
          data-icon-motion={isSmoothMode ? 'off' : undefined}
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
          onLostPointerCapture={handleDockPointerCancel}
          className={`sdn-dock ${lowEndDevice || isSmoothMode ? 'low-fx' : ''} ${
            activeInteractiveTabId === null ? 'ind-hidden' : ''
          } ${
            shouldHideBottomNav ? 'pointer-events-none invisible hidden' : 'pointer-events-auto'
          }`}
        >
          {/* Single-piece red glass indicator (never split, never moves onto hamburger) */}
          <span ref={indicatorRef} className="sdn-ind" aria-hidden="true" />

          {interactiveTabs.map((item, index) => {
            const isSelected = activeInteractiveTabId === item.id;
            const isAiTab = item.id === 'ai';

            return (
              <button
                key={item.id}
                type="button"
                tabIndex={0}
                data-t={item.id}
                data-nav-tab={item.id}
                data-ai-nav-fab={isAiTab ? 'true' : undefined}
                data-testid={isAiTab ? 'bottom-nav-ai-fab' : undefined}
                ref={(el) => {
                  tabBtnRefs.current[item.id] = el;
                }}
                aria-current={isSelected ? 'page' : undefined}
                aria-label={item.label}
                title={item.label}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
                onPointerDownCapture={(event) => {
                  const tab = item.navStoreId ?? 'ai';
                  const touchIntent = event.isPrimary && event.button === 0 && !isSelected && event.pointerType !== 'mouse';
                  const network = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
                  if (touchIntent && !network?.saveData && navigator.onLine && ['home', 'commons'].includes(tab)) {
                    prefetchTabRouteAndData(tab, user?.uid);
                  } else {
                    warmStudentRoute(tab);
                  }
                }}
                onPointerEnter={(e) => {
                  if (e.pointerType === 'mouse') prefetchTabRouteAndData(item.navStoreId ?? 'ai', user?.uid);
                }}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const pointer = handledPointer.current;
                  handledPointer.current = null;
                  if (e.detail !== 0 && pointer !== null &&
                      (!('pointerId' in e.nativeEvent) || e.nativeEvent.pointerId === pointer)) return;
                  commitInteractiveTab(item.id);
                }}
                className={`sdn-t sdn-tab-btn pointer-events-auto ${isSelected ? 'on is-active' : ''}`}
              >
                <span className="sdn-icon" aria-hidden="true">{item.icon}</span>
                <span className="sr-only">{item.label}</span>
              </button>
            );
          })}

          {/* 1px separator isolating the untouchable hamburger */}
          <span className="sdn-sep" aria-hidden="true" />

          <button
            data-nav-tab="menu"
            ref={menuBtnRef}
            type="button"
            tabIndex={0}
            aria-current={activeTabId === 'menu' ? 'page' : undefined}
            aria-label={quickMenuLabel}
            title={quickMenuLabel}
            onKeyDown={(e) => handleTabKeyDown(e, INTERACTIVE_TAB_IDS.length)}
            aria-haspopup="dialog"
            aria-expanded={quickOpen}
            onClick={openQuickMenu}
            className="sdn-hb sdn-tab-btn pointer-events-auto"
          >
            <span className="sdn-icon" aria-hidden="true"><Menu size={22} strokeWidth={2} /></span>
            <span className="sr-only">{quickMenuLabel}</span>
          </button>

          {/* Floating label tooltip bubble */}
          <em ref={tipRef} className="sdn-tip" aria-hidden="true" />
      </nav>
    </div>
    </>
  );

  return typeof document !== 'undefined'
    ? createPortal(navBarElement, document.body)
    : navBarElement;
}

export const DashboardBottomNav = memo(DashboardBottomNavComponent);
export default DashboardBottomNav;
