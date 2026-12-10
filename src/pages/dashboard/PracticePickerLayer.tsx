import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useBodyScrollLock } from '@/utils/scrollLock';

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function PracticePickerLayer({ labelId, panelClass, close, children }: {
  labelId: string;
  panelClass: string;
  close: () => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useBodyScrollLock(true, 'practice-picker');

  useEffect(() => {
    const opener = document.activeElement;
    const dialog = panel.current;
    dialog?.focus({ preventScroll: true });
    return () => {
      const focused = document.activeElement;
      if (opener instanceof HTMLElement && opener.isConnected &&
        (focused === document.body || dialog?.contains(focused))) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);

  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'Tab') {
      const controls = [...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)]
        .filter((control) => control.getClientRects().length && !control.closest('[hidden], [inert]'));
      const first = controls[0];
      const last = controls.at(-1);
      const current = document.activeElement;
      if (!first || !last) {
        event.preventDefault();
      } else if (event.shiftKey && (current === first || current === event.currentTarget)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && current === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  if (typeof document === 'undefined') return null;
  // The dock's observer watches direct children of the body for modal layers.
  // The separate stacking level also keeps the actions reachable in the first frame.
  return createPortal(
    <div
      data-modal-layer="true"
      data-practice-picker-layer=""
      className="fixed inset-0 z-[1100] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[var(--overlay-scrim)] backdrop-blur-[2px]"
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelId}
        tabIndex={-1}
        onKeyDown={handleKey}
        className={panelClass}
      >
        {children}
      </div>
    </div>,
    document.body
  );
}
