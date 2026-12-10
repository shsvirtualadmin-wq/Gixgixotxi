// Tab remains native between controls; only intercept when it would leave the reader.
export function containFormulaDialogFocus(dialog: HTMLElement, initial: HTMLElement) {
  const doc = dialog.ownerDocument;
  const focusInitial = () => initial.focus({ preventScroll: true });
  focusInitial();

  const containFocus = (event: FocusEvent) => {
    if (event.target && !dialog.contains(event.target as Node)) focusInitial();
  };
  const cycleTab = (event: KeyboardEvent) => {
    if (event.key !== 'Tab' || event.defaultPrevented) return;
    const controls = Array.from(dialog.querySelectorAll<HTMLElement>(
      'button, a[href], input, select, textarea, [tabindex]',
    )).filter((element) =>
      element.tabIndex >= 0 && !element.matches(':disabled') &&
      element.getClientRects().length > 0 &&
      doc.defaultView?.getComputedStyle(element).visibility === 'visible'
    );
    const first = controls[0] ?? dialog;
    const last = controls[controls.length - 1] ?? dialog;
    const active = doc.activeElement;
    if (!controls.some((element) => element === active) ||
        (event.shiftKey ? active === first : active === last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus({ preventScroll: true });
    }
  };

  doc.addEventListener('focusin', containFocus);
  doc.addEventListener('keydown', cycleTab);
  return () => {
    doc.removeEventListener('focusin', containFocus);
    doc.removeEventListener('keydown', cycleTab);
  };
}
