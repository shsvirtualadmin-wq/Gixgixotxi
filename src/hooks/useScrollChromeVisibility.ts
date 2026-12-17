import { createScrollHeader } from './scrollHeader';
import { useLayoutEffect } from 'react';
import { useLocation } from 'react-router-dom';

// React to the first pixel. Keep a small reversal tolerance for inertial jitter.
const HIDE_DISTANCE = 1;
const REVEAL_DISTANCE = 2;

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
  return Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"], [data-admin-sheet]'))
    .some(el => !el.closest('dialog:not([open]), [hidden], [aria-hidden="true"], [inert], .pointer-events-none'));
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

// Track the last turning point, so small movements accumulate and a reversal
// never has to undo a partially completed downward gesture first.
export function useScrollChromeVisibility(): void {
  const location = useLocation();

  useLayoutEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    setChromeHidden(false);
    const anchors = new WeakMap<EventTarget, number>();
    anchors.set(window, Math.max(0, readScrollY(window)));
    // A restored scroll pane may already be partway down when this route mounts.
    document.querySelectorAll<HTMLElement>(
      '.student-scroll-viewport, [data-student-scroll-container="true"], [data-scroll-chrome-container="true"]',
    ).forEach(pane => anchors.set(pane, Math.max(0, pane.scrollTop)));

    const commons = location.pathname === '/saved' || /^\/(?:dashboard\/)?commons(?:\/|$)/.test(location.pathname);
    const header = createScrollHeader(commons);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let tracking = false;
    const reset = () => {
      tracking = false;
      header.reset();
      setChromeHidden(false);
    };
    reduced.addEventListener?.('change', reset);
    let lastPane: EventTarget | null = null;
    const handleScrollCapture = (event: Event) => {
      const target = event.target === document ? window : event.target;
      if (!target) return;
      if (target !== lastPane) {
        if (!isTrackableScrollTarget(target)) return;
        lastPane = target;
      }
      const y = Math.max(0, readScrollY(target as Window | HTMLElement));
      const anchor = anchors.get(target) ?? 0;
      if (!reduced.matches) {
        const delta = y - anchor;
        if (!tracking && delta > 0 && (isEditableFocused() || isAnyModalOrDrawerOpen())) {
          anchors.set(target, y);
          return;
        }
        if (header.move(delta, y === 0)) {
          anchors.set(target, y);
          if (delta !== 0 || y === 0) {
            tracking = y > 0 && delta > 0;
            setChromeHidden(tracking);
          }
          return;
        }
      }
      const hidden = document.documentElement.hasAttribute('data-chrome-hidden');
      if (y === 0) {
        anchors.set(target, y);
        if (hidden) setChromeHidden(false);
        return;
      }
      if (hidden) {
        if (y > anchor) anchors.set(target, y);
        else if (anchor - y >= REVEAL_DISTANCE) {
          anchors.set(target, y);
          setChromeHidden(false);
        }
        return;
      }
      if (y < anchor) anchors.set(target, y);
      if (y - anchor < HIDE_DISTANCE) return;
      anchors.set(target, y);
      if (!isEditableFocused() && !isAnyModalOrDrawerOpen()) setChromeHidden(true);
    };

    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && (target.closest(FOCUSABLE_INPUT_SELECTOR) || target.closest('[data-scroll-hide-top="true"], [data-scroll-hide-bottom="true"]'))) {
        reset();
      }
    };

    window.addEventListener('scroll', handleScrollCapture, { passive: true, capture: true });
    document.addEventListener('focusin', handleFocusIn, { passive: true });

    return () => {
      window.removeEventListener('scroll', handleScrollCapture, true);
      document.removeEventListener('focusin', handleFocusIn);
      reduced.removeEventListener?.('change', reset);
      reset();
    };
  }, [location.pathname, location.search]);
}
