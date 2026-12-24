import React, { useLayoutEffect, useRef, useState } from 'react';
import { SheetDismissGrip } from '@/components/ui/SheetDismissGrip';

type PanelKind = 'add' | 'mentor' | 'depth';
const WIDTH: Record<PanelKind, number> = { add: 340, mentor: 390, depth: 390 };
const BREAKPOINT = '(min-width: 768px)';

interface Props {
  id: string;
  label: string;
  closeLabel: string;
  kind: PanelKind;
  open: boolean;
  onClose: () => void;
  anchor?: HTMLElement | null;
  fallbackAnchor: React.RefObject<HTMLElement | null>;
  children: React.ReactNode;
}

/** The same content/handlers remain in the touch sheet and desktop popover. */
export function AiResponsivePanel({
  id, label, closeLabel, kind, open, onClose, anchor, fallbackAnchor, children,
}: Props) {
  const [wide, setWide] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia(BREAKPOINT).matches
  );
  const outerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useLayoutEffect(() => {
    const media = window.matchMedia(BREAKPOINT);
    const update = () => setWide(media.matches);
    media.addEventListener('change', update);
    update();
    return () => media.removeEventListener('change', update);
  }, []);

  useLayoutEffect(() => {
    // Prevent hidden panels from retaining keyboard-focusable descendants
    // during the mobile animation or before a desktop popover is positioned.
    if (outerRef.current) outerRef.current.inert = !open;
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !wide) return;
    const outer = outerRef.current;
    const panel = panelRef.current;
    if (!outer || !panel) return;

    const getAnchor = () => {
      // A desktop drawer or previous panel can close while opening this one.
      // Fall back to the still-mounted composer control.
      for (const candidate of [anchor, fallbackAnchor.current]) {
        if (candidate?.isConnected && candidate.getClientRects().length &&
            candidate.getBoundingClientRect().width > 0) return candidate;
      }
      return null;
    };
    const trigger = getAnchor();
    const margin = 12;
    const gap = 8;
    let outside = false;
    let frame = 0;
    const place = () => {
      const viewport = window.visualViewport;
      const vx = viewport?.offsetLeft ?? 0;
      const vy = viewport?.offsetTop ?? 0;
      const vw = viewport?.width ?? window.innerWidth;
      const vh = viewport?.height ?? window.innerHeight;
      const width = Math.min(WIDTH[kind], Math.max(1, vw - margin * 2));
      outer.style.setProperty('--bai-pop-width', `${width}px`);

      const bounds = getAnchor()?.getBoundingClientRect();
      const anchorTop = bounds?.top ?? vy + vh / 2;
      const anchorBottom = bounds?.bottom ?? anchorTop;
      const roomAbove = Math.max(0, anchorTop - vy - margin - gap);
      const roomBelow = Math.max(0, vy + vh - margin - anchorBottom - gap);
      const naturalHeight = panel.scrollHeight + Math.max(0, panel.offsetHeight - panel.clientHeight);
      // Prefer below when all content fits; otherwise use the larger side.
      // Clamp and scroll rather than allowing large sheets to leave the viewport.
      const above = roomBelow < naturalHeight && (roomAbove >= naturalHeight || roomAbove > roomBelow);
      const available = above ? roomAbove : roomBelow;
      const maxHeight = Math.min(Math.max(1, vh - margin * 2), Math.max(120, available));
      const height = Math.min(naturalHeight, maxHeight);
      const left = Math.max(vx + margin, Math.min(
        bounds?.left ?? vx + (vw - width) / 2,
        vx + vw - margin - width,
      ));
      const wantedTop = above ? anchorTop - gap - height : anchorBottom + gap;
      const top = Math.max(vy + margin, Math.min(wantedTop, vy + vh - margin - height));
      outer.style.setProperty('--bai-pop-left', `${left}px`);
      outer.style.setProperty('--bai-pop-top', `${top}px`);
      outer.style.setProperty('--bai-pop-max-height', `${maxHeight}px`);
      outer.dataset.placement = above ? 'above' : 'below';
      outer.dataset.positioned = 'true';
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };

    // Place synchronously before the first paint, then track resizing, scroll,
    // viewport changes (including iPad zoom/keyboard), and composer growth.
    panel.scrollTop = 0;
    place();
    panel.focus({ preventScroll: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    observer?.observe(panel);
    if (trigger) observer?.observe(trigger);
    const app = outer.closest('.bai-root')?.querySelector('.bai-app');
    const composer = app?.querySelector('.bai-bar');
    if (app) observer?.observe(app);
    if (composer) observer?.observe(composer);
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    window.visualViewport?.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('scroll', schedule);
    // When a sidebar closes, its width transition shifts the anchor.
    app?.addEventListener('transitionend', schedule);

    const onOutside = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Node) || panel.contains(target) || getAnchor()?.contains(target)) return;
      // A higher-priority sheet (e.g. the plan upgrade) is still handled by the
      // parent overlay. Do not dismiss its underlying popover due to its clicks.
      if (target instanceof Element && target.closest('.bai-ov.on') && !outer.contains(target)) return;
      outside = true;
      closeRef.current();
    };
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('focusin', onOutside, true);

    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      window.visualViewport?.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('scroll', schedule);
      app?.removeEventListener('transitionend', schedule);
      document.removeEventListener('pointerdown', onOutside, true);
      document.removeEventListener('focusin', onOutside, true);
      delete outer.dataset.positioned;
      // Escape, selection, and Close return keyboard focus. A click outside
      // should instead be free to focus the newly clicked control.
      if (!outside) requestAnimationFrame(() => {
        if (outer.classList.contains("on")) return;
        const active = document.activeElement;
        if (active === document.body || panel.contains(active)) {
          if (trigger?.isConnected) trigger.focus({ preventScroll: true });
        }
      });
    };
  }, [open, wide, anchor, fallbackAnchor, kind]);

  return (
    <div
      ref={outerRef}
      id={id}
      className={`bai-ov${wide ? ` bai-popover bai-popover-${kind}` : ''}${open ? ' on' : ''}`}
      onClick={wide ? undefined : onClose}
      role="dialog"
      aria-modal={wide ? undefined : true}
      aria-label={label}
      aria-hidden={!open}
    >
      <div
        ref={panelRef}
        className="bai-sh"
        data-boardly-swipe-panel={wide ? undefined : 'controlled'}
        tabIndex={wide && open ? -1 : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        {wide
          ? <button type="button" className="bai-pop-close" aria-label={closeLabel} onClick={onClose}>Close</button>
          : <SheetDismissGrip label={closeLabel} onDismiss={onClose} />}
        {children}
      </div>
    </div>
  );
}
