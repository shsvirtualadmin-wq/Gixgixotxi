import { useLayoutEffect } from 'react';
import { useLocation } from 'react-router-dom';

const SCROLL_DELTA_THRESHOLD = 8;
const TOP_PIN_THRESHOLD = 28;
const MIN_HIDE_SCROLL_Y = 56;

const FOCUSABLE_INPUT_SELECTOR =
  'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, select, [contenteditable="true"], [role="searchbox"], [role="combobox"]';

const MODAL_OR_DRAWER_SELECTOR =
  '[role="dialog"], [aria-modal="true"], [data-admin-sheet], [data-fullscreen-modal="true"], .more-sheet-panel, .avatar-dropdown-panel, .aqb-sheet-backdrop';

function isAnyModalOrDrawerOpen(): boolean {
  if (typeof document === 'undefined') return false;
  const body = document.body;
  if (
    body.getAttribute('data-modal-open') === 'true' ||
    body.getAttribute('data-drawer-open') === 'true' ||
    body.getAttribute('data-hamburger-sheet-open') === 'true' ||
    body.getAttribute('data-chat-open') === 'true' ||
    body.classList.contains('modal-open')
  ) {
    return true;
  }
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"], [data-admin-sheet]'));
}

function isEditableFocused(): boolean {
  if (typeof document === 'undefined') return false;
  const active = document.activeElement;
  if (!active || active === document.body || active === document.documentElement) {
    return false;
  }
  return active instanceof HTMLElement && Boolean(active.closest(FOCUSABLE_INPUT_SELECTOR));
}

function isTrackableScrollTarget(target: EventTarget | null): target is Window | Document | HTMLElement {
  if (!target || typeof window === 'undefined') return false;
  if (target === window || target === document) return true;
  if (!(target instanceof HTMLElement)) return false;

  // Ignore horizontal carousels, explicit opt-outs, and scroll panes inside modals/sheets/drawers
  if (target.closest('[data-ignore-chrome-scroll="true"]')) return false;
  if (target.closest(MODAL_OR_DRAWER_SELECTOR)) return false;

  // Always allow the primary docked student scroll viewport or primary settings scroll pane
  if (
    target.getAttribute('data-student-scroll-container') === 'true' ||
    target.classList.contains('student-scroll-viewport') ||
    target.getAttribute('data-scroll-chrome-container') === 'true'
  ) {
    return true;
  }

  // Only track substantial vertical scroll containers (skip tiny sidebars, chip bars, dropdowns)
  const verticalRange = target.scrollHeight - target.clientHeight;
  if (verticalRange < 96) return false;
  if (target.clientHeight < Math.min(260, window.innerHeight * 0.45)) return false;
  if (target.clientWidth < Math.min(280, window.innerWidth * 0.55)) return false;

  return true;
}

function readScrollY(target: Window | Document | HTMLElement): number {
  if (target === window || target === document) {
    return (
      window.scrollY ||
      window.pageYOffset ||
      document.documentElement?.scrollTop ||
      document.body?.scrollTop ||
      0
    );
  }
  return target instanceof HTMLElement ? target.scrollTop || 0 : 0;
}

function setChromeHidden(hidden: boolean): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (hidden) {
    if (root.getAttribute('data-chrome-hidden') !== 'true') {
      root.setAttribute('data-chrome-hidden', 'true');
    }
  } else if (root.getAttribute('data-chrome-hidden') === 'true') {
    root.removeAttribute('data-chrome-hidden');
  }
}

/**
 * Global Facebook-style scroll chrome visibility controller.
 * - Scroll down (>= 8px past top): slides top header up & bottom nav down via GPU transform + opacity.
 * - Scroll up (>= 8px): immediately slides both back into view.
 * - At the very top of the page (<= 28px): always visible.
 * - Never hides while a modal, drawer, search input, or form input is focused/open.
 * - Resets to visible on every route change.
 */
export function useScrollChromeVisibility(): void {
  const location = useLocation();

  // Always reset to visible whenever the route changes
  useLayoutEffect(() => {
    setChromeHidden(false);
  }, [location.pathname, location.search]);

  useLayoutEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const lastYByTarget = new WeakMap<EventTarget, number>();
    let pendingTarget: Window | Document | HTMLElement | null = null;
    let rafId = 0;

    const processScroll = () => {
      rafId = 0;
      const target = pendingTarget;
      pendingTarget = null;
      if (!target) return;

      const currentY = Math.max(0, readScrollY(target));
      const prevY = lastYByTarget.get(target) ?? 0;

      // Always show at top of page, or when a modal/drawer is open, or when an input/search is focused
      if (currentY <= TOP_PIN_THRESHOLD || isEditableFocused()) {
        lastYByTarget.set(target, currentY);
        setChromeHidden(false);
        return;
      }

      const delta = currentY - prevY;
      if (Math.abs(delta) < SCROLL_DELTA_THRESHOLD) {
        return;
      }

      lastYByTarget.set(target, currentY);

      if (delta > 0 && currentY >= MIN_HIDE_SCROLL_Y) {
        if (!document.documentElement.hasAttribute('data-chrome-hidden') && !isAnyModalOrDrawerOpen()) {
          setChromeHidden(true);
        }
      } else if (delta < 0) {
        setChromeHidden(false);
      }
    };

    const handleScrollCapture = (event: Event) => {
      const target = event.target === document ? window : event.target;
      if (!isTrackableScrollTarget(target)) return;
      pendingTarget = target;
      if (!rafId) {
        rafId = window.requestAnimationFrame(processScroll);
      }
    };

    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && (target.closest(FOCUSABLE_INPUT_SELECTOR) || target.closest('[data-scroll-hide-top="true"], [data-scroll-hide-bottom="true"]'))) {
        setChromeHidden(false);
      }
    };

    window.addEventListener('scroll', handleScrollCapture, { passive: true, capture: true });
    document.addEventListener('focusin', handleFocusIn, { passive: true });

    return () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('scroll', handleScrollCapture, true);
      document.removeEventListener('focusin', handleFocusIn);
      setChromeHidden(false);
    };
  }, [location.pathname, location.search]);
}
