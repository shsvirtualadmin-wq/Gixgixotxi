import { useRef, type PointerEvent } from 'react';
import './sheetDismissGrip.css';

const SLIDE_MS = 520;
const SLIDE_EASE = 'cubic-bezier(.25,.8,.25,1)';
const DISMISS_DISTANCE = 48;
const PANEL = '[data-boardly-swipe-panel]';
function skipMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.matches('.low-fx, [data-low-fx="true"]');
}

/** Close an opted-in sheet from its current finger position. */
export function dismissSlidingPanel(panel: HTMLElement | null, close: () => void, offset = 0) {
  if (!panel || skipMotion() || !panel.animate) {
    if (panel) panel.style.removeProperty('translate');
    close();
    return;
  }
  if (panel.dataset.swipeClosing === 'true') return;
  panel.dataset.swipeClosing = 'true';
  if (panel.dataset.boardlySwipePanel === 'controlled') {
    close();
    window.setTimeout(() => {
      panel.style.removeProperty('translate');
      delete panel.dataset.swipeClosing;
    }, SLIDE_MS);
    return;
  }

  const end = Math.max(panel.offsetHeight, window.innerHeight - panel.getBoundingClientRect().top + offset);
  const anim = panel.animate(
    [{ translate: `0 ${offset}px` }, { translate: `0 ${end}px` }],
    { duration: SLIDE_MS, easing: SLIDE_EASE, fill: 'forwards' },
  );
  const done = () => {
    if (panel.dataset.swipeClosing !== 'true') return;
    close();
    delete panel.dataset.swipeClosing;
    panel.style.removeProperty('translate');
    anim.cancel();
  };
  const timeout = window.setTimeout(done, SLIDE_MS + 60);
  void anim.finished.then(() => { window.clearTimeout(timeout); done(); }).catch(() => window.clearTimeout(timeout));
}

type Props = { onDismiss: () => void; label?: string; className?: string; disabled?: boolean; guard?: boolean };

export function SheetDismissGrip({ onDismiss, label = 'Close panel', className = '', disabled = false, guard = false }: Props) {
  const drag = useRef<{ id: number; y: number; offset: number; panel: HTMLElement } | null>(null);
  const suppressClick = useRef(false);

  function close(panel: HTMLElement | null, offset = 0) {
    if (guard) {
      panel?.style.removeProperty('translate');
      onDismiss();
    } else dismissSlidingPanel(panel, onDismiss, offset);
  }
  function start(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || drag.current) return;
    const panel = event.currentTarget.closest<HTMLElement>(PANEL);
    if (!panel || panel.dataset.swipeClosing === 'true') return;
    suppressClick.current = false;
    drag.current = { id: event.pointerId, y: event.clientY, offset: 0, panel };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const state = drag.current;
    if (!state || state.id !== event.pointerId) return;
    state.offset = Math.max(0, event.clientY - state.y);
    if (Math.abs(event.clientY - state.y) > 8) suppressClick.current = true;
    if (!skipMotion()) state.panel.style.translate = `0 ${state.offset}px`;
  }
  function end(event: PointerEvent<HTMLButtonElement>, cancelled = false) {
    const state = drag.current;
    if (!state || state.id !== event.pointerId) return;
    drag.current = null;
    const offset = cancelled ? state.offset : Math.max(state.offset, event.clientY - state.y);
    if (!cancelled && offset >= DISMISS_DISTANCE) {
      suppressClick.current = true;
      close(state.panel, offset);
    } else {
      state.panel.style.removeProperty('translate');
      if (state.offset && !skipMotion()) {
        state.panel.animate?.([{ translate: `0 ${state.offset}px` }, { translate: '0 0' }], { duration: 230, easing: SLIDE_EASE });
      }
    }
  }

  return <button type="button" disabled={disabled} aria-label={label} className={`boardly-sheet-dismiss-grip ${className}`}
    onPointerDown={start} onPointerMove={move} onPointerUp={end}
    onPointerCancel={event => end(event, true)} onLostPointerCapture={event => end(event, true)}
    onClick={event => {
      event.stopPropagation();
      if (event.detail === 0 || !suppressClick.current) {
        close(event.currentTarget.closest<HTMLElement>(PANEL));
      }
      suppressClick.current = false;
    }}
  ><span aria-hidden="true" /></button>;
}
